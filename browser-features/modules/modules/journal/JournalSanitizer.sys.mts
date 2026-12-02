// SPDX-License-Identifier: MPL-2.0

/**
 * JournalSanitizer — when Firefox clears history, clear the same range from
 * the browser journal. DRAFT.
 *
 * It listens to the notifications SessionStore itself listens to, which
 * ClearDataService sends for its session-history cleaner:
 *
 * | notification                                   | data            | journal                     |
 * | ---------------------------------------------- | --------------- | --------------------------- |
 * | browser:purge-session-history                  | none            | wipe everything             |
 * | browser:purge-session-history                  | from (µs)       | erase [from, now]           |
 * | browser:purge-session-history-for-domain       | base domain     | erase the site's visits     |
 * | contextual-identity-deleted                    | identity        | erase the container's visits |
 *
 * TODO(verify): the exact topics and their data, against the Gecko this
 * Floorp is built on (ClearDataService.sys.mjs, SessionHistoryCleaner).
 */

import {
  erasuresForBaseDomain,
  erasuresForContainer,
  erasuresForRange,
} from "../../common/journal/ops.ts";
import { HosigraphJournal } from "./HosigraphJournal.sys.mts";

const LOG = "[JournalSanitizer]";

const TOPIC_PURGE = "browser:purge-session-history";
const TOPIC_PURGE_DOMAIN = "browser:purge-session-history-for-domain";
const TOPIC_CONTAINER_DELETED = "contextual-identity-deleted";

type ObserverSubject = { wrappedJSObject?: { userContextId?: number } } | null;

/** Clearing must not be lost to a quit in the middle: queue them, one at a time. */
let chain: Promise<void> = Promise.resolve();
function run(what: string, fn: () => Promise<void>): void {
  chain = chain.then(fn).catch((e: unknown) => {
    console.error(LOG, what, e);
  });
}

const observer = {
  observe(subject: ObserverSubject, topic: string, data: string | null): void {
    switch (topic) {
      case TOPIC_PURGE: {
        if (!data) {
          run("wipe", () => HosigraphJournal.wipe());
          return;
        }
        const fromMicros = Number(data);
        if (!Number.isFinite(fromMicros)) return;
        run("erase range", () =>
          HosigraphJournal.erase([
            erasuresForRange(fromMicros, Date.now() * 1000),
          ]));
        return;
      }
      case TOPIC_PURGE_DOMAIN:
        if (data) {
          run(
            "erase domain",
            () => HosigraphJournal.erase(erasuresForBaseDomain(data)),
          );
        }
        return;
      case TOPIC_CONTAINER_DELETED: {
        const id = subject?.wrappedJSObject?.userContextId;
        if (typeof id === "number") {
          run(
            "erase container",
            () => HosigraphJournal.erase(erasuresForContainer(id)),
          );
        }
        return;
      }
    }
  },
  QueryInterface: ChromeUtils.generateQI(["nsIObserver"]),
};

let registered = false;

export const JournalSanitizer = {
  register(): void {
    if (registered) return;
    registered = true;
    for (
      const topic of [TOPIC_PURGE, TOPIC_PURGE_DOMAIN, TOPIC_CONTAINER_DELETED]
    ) {
      Services.obs.addObserver(observer, topic);
    }
  },
  /** Resolves when every clearing asked so far is done. For tests and shutdown. */
  idle(): Promise<void> {
    return chain;
  },
};
