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
  JournalLossView,
  JournalSnapshot,
} from "../common/journal/types.ts";

const launchDevPort = launchDevPorts();
const LOG = "[NRJournalParent]";
const WORKSPACE_STORE_PREF = "floorp.workspaces.v4.store";
const DAY = 24 * 60 * 60 * 1000;

type Answer = { ok: true; data: unknown } | { ok: false; error: string };

type RestoreFuncs = {
  restore(request: {
    at: number;
    how: "replace" | "add";
    workspaceId?: string;
    tabKeys?: string[];
  }): Promise<unknown>;
  openPages(
    name: string,
    pages: { url: string; title: string }[],
  ): Promise<unknown>;
  showWorkspaceNamed(name: string): boolean;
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

const strings = (v: unknown, max: number): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string").slice(0, max)
    : [];

/** What the page shows of a loss: titles and where they were, no history. */
function lossView(loss: JournalLossView) {
  const live = liveWorkspaceNames();
  const liveNames = new Set([...live.values()].map((w) => w.name));
  const names = new Map(loss.workspaces.map((w) => [w.workspaceId, w]));
  const counts = new Map<string, number>();
  for (const t of loss.tabs) {
    if (t.workspaceId) {
      counts.set(t.workspaceId, (counts.get(t.workspaceId) ?? 0) + 1);
    }
  }
  const ids = new Set([...counts.keys(), ...loss.removedWorkspaceIds]);
  return {
    id: `${loss.start}-${loss.end}`,
    kind: loss.kind,
    start: loss.start,
    end: loss.end,
    workspaces: [...ids].map((id) => {
      const name = names.get(id)?.name || live.get(id)?.name || "";
      return {
        workspaceId: id,
        name,
        icon: names.get(id)?.icon || live.get(id)?.icon || "",
        // The restore finds a workspace by its id, then by its name.
        exists: live.has(id) || (name !== "" && liveNames.has(name)),
        removed: loss.removedWorkspaceIds.includes(id),
        tabCount: counts.get(id) ?? 0,
      };
    }),
    tabs: loss.tabs.map((t) => {
      const shown = t.history[t.history.length - 1];
      return {
        tabKey: t.tabKey,
        workspaceId: t.workspaceId,
        url: shown.url,
        title: shown.title,
        pages: t.history.length,
      };
    }),
  };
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
        case "status": {
          // Look for records before anything can start the journal: reading
          // moments starts its process, which makes the directory.
          const hasRecords = await j.hasRecords();
          return {
            ok: true,
            data: {
              enabled: j.recording,
              lastCheckpoint: j.recording
                ? (await j.moments(1))[0] ?? null
                : null,
              hasRecords,
            },
          };
        }
        case "moments":
          return { ok: true, data: await j.moments(num(a.limit, 50)) };
        case "stateAt":
          return {
            ok: true,
            data: preview(await j.stateAt(num(a.at, Date.now()))),
          };
        case "dayStats": {
          const from = num(a.from, Date.now() - DAY);
          const to = num(a.to, Date.now());
          return {
            ok: true,
            data: { pages: (await j.visitTimes(from, to)).length },
          };
        }
        case "losses": {
          const losses = await j.losses(num(a.days, 7));
          return { ok: true, data: losses.map(lossView) };
        }
        case "search": {
          const from = num(a.from, 0);
          const to = num(a.to, Date.now());
          const hits = await j.searchVisits(String(a.text ?? ""), {
            prefixLast: true,
            limit: 400,
          });
          return {
            ok: true,
            data: hits.filter((h) => h.at >= from && h.at < to).slice(
              0,
              num(a.limit, 50),
            ),
          };
        }
        case "topics": {
          const to = num(a.to, Date.now());
          return {
            ok: true,
            data: await j.topics({
              from: num(a.from, to - 7 * DAY),
              to,
              maxPages: 800,
            }),
          };
        }
        case "wipe":
          await j.wipe();
          return { ok: true, data: true };
        case "nameTopic": {
          const words = strings(a.words, 50);
          if (words.length === 0) return { ok: false, error: "no-words" };
          j.nameTopic(words, String(a.name ?? ""));
          return { ok: true, data: true };
        }
        case "restore": {
          const funcs = this.#windowFuncs();
          if (!funcs) return { ok: false, error: "journal-window-unavailable" };
          const tabKeys = strings(a.tabKeys, 5000);
          const result = await funcs.restore({
            at: num(a.at, Date.now()),
            how: a.how === "replace" ? "replace" : "add",
            workspaceId: typeof a.workspaceId === "string"
              ? a.workspaceId
              : undefined,
            tabKeys: tabKeys.length > 0 ? tabKeys : undefined,
          });
          return { ok: true, data: JSON.parse(JSON.stringify(result)) };
        }
        case "openPages": {
          const funcs = this.#windowFuncs();
          if (!funcs) return { ok: false, error: "journal-window-unavailable" };
          const pages = (Array.isArray(a.pages) ? a.pages : [])
            .filter((p): p is { url: string; title: string } =>
              typeof p?.url === "string" && typeof p?.title === "string"
            )
            .slice(0, 500);
          const result = await funcs.openPages(String(a.name ?? ""), pages);
          return { ok: true, data: JSON.parse(JSON.stringify(result)) };
        }
        case "showWorkspace": {
          const funcs = this.#windowFuncs();
          return {
            ok: true,
            data: funcs?.showWorkspaceNamed(String(a.name ?? "")) ?? false,
          };
        }
        default:
          return { ok: false, error: "unknown-op" };
      }
    } catch (e) {
      console.error(LOG, op, e);
      return { ok: false, error: String(e) };
    }
  }

  #windowFuncs(): RestoreFuncs | null {
    const win = this.browsingContext?.topChromeWindow as
      | (Window & { browserJournalFuncs?: RestoreFuncs })
      | null;
    return win?.browserJournalFuncs ?? null;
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
