// SPDX-License-Identifier: MPL-2.0

/**
 * Answers the settings page's journal calls: reads go to HosigraphJournal, a
 * restore goes to the requesting browser window (browser-journal, which hands
 * it to the workspace backup's restore).
 */

import { HUB_DEV_PAGES } from "#libs/shared/dev-ports/defines.ts";
import { launchDevPorts } from "../common/dev-port-offset.ts";
import type {
  BrowserJournalService,
  JournalSnapshot,
} from "../common/journal/types.ts";

const launchDevPort = launchDevPorts();
const LOG = "[NRJournalParent]";
const WORKSPACE_STORE_PREF = "floorp.workspaces.v4.store";
const DAY = 24 * 60 * 60 * 1000;

type Answer = { ok: true; data: unknown } | { ok: false; error: string };

type RestoreFuncs = {
  restoreAt(
    at: number,
    how: "replace" | "add",
    workspaceId?: string,
  ): Promise<unknown>;
};

function journal(): BrowserJournalService {
  return (ChromeUtils.importESModule(
    "resource://noraneko/modules/journal/HosigraphJournal.sys.mjs",
  ) as { HosigraphJournal: BrowserJournalService }).HosigraphJournal;
}

const num = (v: unknown, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;

/** Workspace id → name and icon, as the workspace store has them now. */
function liveWorkspaceNames(): Map<string, { name: string; icon: string }> {
  const names = new Map<string, { name: string; icon: string }>();
  try {
    const store = JSON.parse(
      Services.prefs.getStringPref(WORKSPACE_STORE_PREF, "{}"),
    ) as { data?: unknown };
    if (Array.isArray(store.data)) {
      for (const item of store.data) {
        if (!Array.isArray(item) || typeof item[0] !== "string") continue;
        const ws = (item[1] ?? {}) as Record<string, unknown>;
        names.set(item[0], {
          name: typeof ws.name === "string" ? ws.name : "",
          icon: typeof ws.icon === "string" ? ws.icon : "",
        });
      }
    }
  } catch {
    // An unreadable store: names come from the journal alone.
  }
  return names;
}

/** What the time machine shows of a snapshot: no history lists. */
function preview(snapshot: JournalSnapshot) {
  const live = liveWorkspaceNames();
  const ids = new Set<string>();
  for (const tab of snapshot.tabs) {
    if (tab.workspaceId) ids.add(tab.workspaceId);
  }
  const fromJournal = new Map(
    snapshot.workspaces.map((w) => [w.workspaceId, w]),
  );
  return {
    at: snapshot.at,
    workspaces: [...ids].map((id) => ({
      workspaceId: id,
      name: fromJournal.get(id)?.name || live.get(id)?.name || "",
      icon: fromJournal.get(id)?.icon || live.get(id)?.icon || "",
      exists: live.has(id),
    })),
    tabs: snapshot.tabs
      .filter((t) => t.history.length > 0)
      .map((t) => {
        const shown = t.history[t.history.length - 1];
        return {
          workspaceId: t.workspaceId,
          url: shown.url,
          title: shown.title,
          pinned: t.pinned,
          userContextId: t.userContextId,
          pages: t.history.length,
        };
      }),
  };
}

export class NRJournalParent extends JSWindowActorParent {
  async receiveMessage(message: ReceiveMessageArgument): Promise<Answer> {
    if (message.name !== "NRJournal:Call") {
      return { ok: false, error: "unknown-message" };
    }
    if (!this.#trusted()) return { ok: false, error: "untrusted-document" };
    const { op, args } = (message.data ?? {}) as {
      op?: string;
      args?: Record<string, unknown> | null;
    };
    const a = args ?? {};
    try {
      const j = journal();
      switch (op) {
        case "status":
          return {
            ok: true,
            data: {
              enabled: j.enabled,
              lastCheckpoint: (await j.moments(1))[0] ?? null,
            },
          };
        case "moments":
          return { ok: true, data: await j.moments(num(a.limit, 50)) };
        case "stateAt":
          return {
            ok: true,
            data: preview(await j.stateAt(num(a.at, Date.now()))),
          };
        case "activity": {
          const to = num(a.to, Date.now());
          const from = num(a.from, to - DAY);
          const buckets = Math.max(1, Math.min(num(a.buckets, 96), 500));
          const counts = new Array<number>(buckets).fill(0);
          const width = (to - from) / buckets;
          for (const at of await j.visitTimes(from, to)) {
            const i = Math.min(buckets - 1, Math.floor((at - from) / width));
            if (i >= 0) counts[i]++;
          }
          return { ok: true, data: { from, to, counts } };
        }
        case "search":
          return {
            ok: true,
            data: await j.searchVisits(String(a.text ?? ""), {
              prefixLast: true,
              limit: num(a.limit, 30),
            }),
          };
        case "topics": {
          const to = num(a.to, Date.now());
          return {
            ok: true,
            data: await j.topics({
              from: num(a.from, to - 7 * DAY),
              to,
              maxPages: 600,
            }),
          };
        }
        case "restoreAt": {
          const how = a.how === "add" ? "add" : "replace";
          const win = this.browsingContext?.topChromeWindow as
            | (Window & { browserJournalFuncs?: RestoreFuncs })
            | null;
          const funcs = win?.browserJournalFuncs;
          if (!funcs) return { ok: false, error: "journal-window-unavailable" };
          const result = await funcs.restoreAt(
            num(a.at, Date.now()),
            how,
            typeof a.workspaceId === "string" ? a.workspaceId : undefined,
          );
          return { ok: true, data: JSON.parse(JSON.stringify(result)) };
        }
        default:
          return { ok: false, error: "unknown-op" };
      }
    } catch (e) {
      console.error(LOG, op, e);
      return { ok: false, error: String(e) };
    }
  }

  #trusted(): boolean {
    try {
      const uri = this.manager?.documentURI ?? this.browsingContext?.currentURI;
      if (!uri) return false;
      const page = uri.spec.split(/[?#]/)[0];
      if (
        page.startsWith("chrome://noraneko-settings/") || page === "about:hub"
      ) {
        return true;
      }
      if (uri.scheme === "http" && uri.host === "localhost") {
        return launchDevPort.isTrustedPort(String(uri.port), HUB_DEV_PAGES);
      }
    } catch (e) {
      console.error(LOG, "document check", e);
    }
    return false;
  }
}
