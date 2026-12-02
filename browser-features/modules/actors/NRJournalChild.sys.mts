// SPDX-License-Identifier: MPL-2.0

/**
 * The browser journal's bridge for the settings page (about:hub): defines
 * `NRJournal(op, args)` on the page, answered by NRJournalParent.
 */

import { HUB_DEV_PAGES } from "#libs/shared/dev-ports/defines.ts";
import { launchDevPorts } from "../common/dev-port-offset.ts";

const launchDevPort = launchDevPorts();

export class NRJournalChild extends JSWindowActorChild {
  actorCreated() {
    const window = this.contentWindow;
    if (!window) return;
    const href = window.location.href;
    if (
      !launchDevPort.isTrustedPort(window.location.port, HUB_DEV_PAGES) &&
      !href.startsWith("chrome://noraneko-settings") &&
      !href.startsWith("about:hub")
    ) {
      return;
    }
    Cu.exportFunction(
      (op: string, args: unknown) => this.#call(window, op, args),
      window,
      { defineAs: "NRJournal" },
    );
  }

  /** A Promise of the page holding a clone: a chrome object is opaque to it. */
  #call(target: Window, op: string, args: unknown): Promise<unknown> {
    const TargetPromise = (target as unknown as { Promise: PromiseConstructor })
      .Promise;
    let plainArgs: unknown = null;
    try {
      plainArgs = args === undefined ? null : JSON.parse(JSON.stringify(args));
    } catch {
      plainArgs = null;
    }
    return new TargetPromise((resolve: (value: unknown) => void) => {
      this.sendQuery("NRJournal:Call", { op: String(op), args: plainArgs })
        .then(
          (value: unknown) => resolve(Cu.cloneInto(value, target)),
          (error: unknown) =>
            resolve(Cu.cloneInto({ ok: false, error: String(error) }, target)),
        );
    });
  }

  handleEvent(_event: Event): void {
    // The actor is created by DOMDocElementInserted; nothing else to do.
  }
}
