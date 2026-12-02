// SPDX-License-Identifier: MPL-2.0

/**
 * The journal's point in time as a workspace backup file (v2, #3159).
 *
 * The journal knows *what* was open at any moment; the workspace backup's
 * restore knows *how* to bring tabs back safely (URL allowlist, principals,
 * containers, a safety copy before a replace, one restore at a time). So the
 * journal does not restore tabs itself: it writes the moment as a v2 file and
 * hands it to `workspacesBackupFuncs.restoreFile`.
 */

import type {
  JournalSnapshot,
  JournalSnapshotTab,
} from "#modules/common/journal/types.ts";
import type {
  WorkspaceBackupFile,
  WorkspaceBackupTab,
  WorkspaceBackupWindow,
  WorkspaceBackupWorkspace,
} from "../workspaces/utils/backup-types.ts";
import { WORKSPACE_BACKUP_LIMITS } from "../workspaces/utils/backup-types.ts";
import type { TWorkspaceID } from "../workspaces/utils/type.ts";
import type { LiveWorkspaces, RestoreHow } from "./types.ts";

const WORKSPACE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const asWorkspaceId = (id: string | null): TWorkspaceID | null =>
  id !== null && WORKSPACE_ID.test(id) ? id as TWorkspaceID : null;

const clip = (s: string, max: number): string =>
  s.length > max ? s.slice(0, max) : s;

/**
 * `replace`: the whole browser goes back to that moment (workspaces too). The
 * backup restore keeps a safety copy first, so it can be undone from the
 * backup list.
 * `add`: the tabs are added to the current workspace; nothing is closed.
 */
export function snapshotToBackupFile(
  snapshot: JournalSnapshot,
  options: {
    how: RestoreHow;
    /** The workspace store now. Names and order come from it when the journal has none. */
    live: LiveWorkspaces;
    workspacesEnabled: boolean;
    /** Only the tabs of this workspace (add only). */
    onlyWorkspaceId?: string;
    /** Tabs to leave out (add: the ones still open). */
    skipTab?: (tab: JournalSnapshotTab) => boolean;
  },
): WorkspaceBackupFile | null {
  const { live } = options;
  const withWorkspaces = options.how === "replace" && options.workspacesEnabled;

  let tabs = snapshot.tabs.filter((tab) =>
    tab.history.length > 0 &&
    tab.history[tab.history.length - 1].url.length <=
      WORKSPACE_BACKUP_LIMITS.maxUrlLength &&
    (options.onlyWorkspaceId === undefined ||
      tab.workspaceId === options.onlyWorkspaceId) &&
    !(options.skipTab?.(tab) ?? false)
  );
  tabs = tabs.slice(0, WORKSPACE_BACKUP_LIMITS.maxTotalTabs);
  if (tabs.length === 0) return null;

  // The tab looked at last is the one to show.
  let selected = tabs[0];
  for (const tab of tabs) {
    if (tab.history.at(-1)!.at > selected.history.at(-1)!.at) selected = tab;
  }

  const byWindow = new Map<string, WorkspaceBackupTab[]>();
  let focusedWindow = selected.windowKey;
  for (const tab of tabs) {
    const shown = tab.history[tab.history.length - 1];
    const workspaceId = withWorkspaces ? asWorkspaceId(tab.workspaceId) : null;
    const backupTab: WorkspaceBackupTab = {
      state: {
        entries: tab.history.map((h) => ({
          url: h.url,
          title: clip(h.title, WORKSPACE_BACKUP_LIMITS.maxTitleLength),
        })),
        index: tab.history.length,
        userContextId: tab.userContextId,
        pinned: tab.pinned,
      },
      title: clip(shown.title, WORKSPACE_BACKUP_LIMITS.maxTitleLength),
      url: shown.url,
      pinned: tab.pinned,
      isSelected: tab === selected,
      userContextId: tab.userContextId,
      lastShownWorkspaceId: null,
      ...(workspaceId ? { workspaceId } : {}),
    };
    const key = byWindow.size >= WORKSPACE_BACKUP_LIMITS.maxWindows &&
        !byWindow.has(tab.windowKey)
      ? focusedWindow
      : tab.windowKey;
    const list = byWindow.get(key);
    if (list) list.push(backupTab);
    else byWindow.set(key, [backupTab]);
  }
  if (!byWindow.has(focusedWindow)) focusedWindow = [...byWindow.keys()][0];
  const windows: WorkspaceBackupWindow[] = [...byWindow].map((
    [key, windowTabs],
  ) => ({ isFocused: key === focusedWindow, tabs: windowTabs }));

  const file: WorkspaceBackupFile = {
    version: 2,
    kind: "manual",
    mode: withWorkspaces ? "workspaces" : "tabs",
    capturedAt: Math.max(0, Math.trunc(snapshot.at)),
    windows,
  };
  if (!withWorkspaces) return file;

  // Workspaces: every one the tabs are in, and every one there is now (a
  // workspace made after that moment stays, empty).
  const known = new Map(snapshot.workspaces.map((w) => [w.workspaceId, w]));
  const ids: TWorkspaceID[] = [];
  const add = (id: string | null) => {
    const ws = asWorkspaceId(id);
    if (ws && !ids.includes(ws)) ids.push(ws);
  };
  for (const id of live.order) add(id);
  for (const tab of tabs) add(tab.workspaceId);
  const workspaces: WorkspaceBackupWorkspace[] = ids
    .slice(0, WORKSPACE_BACKUP_LIMITS.maxWorkspaces)
    .map((id) => {
      const fromJournal = known.get(id);
      const now = live.workspaces.get(id);
      return {
        workspaceId: id,
        name: clip(
          fromJournal?.name || now?.name || "Workspace",
          WORKSPACE_BACKUP_LIMITS.maxNameLength,
        ),
        userContextId: fromJournal?.userContextId ?? now?.userContextId ?? 0,
        icon: fromJournal?.icon || now?.icon || null,
      };
    });
  const order = workspaces.map((w) => w.workspaceId);
  const defaultID = asWorkspaceId(live.defaultID) !== null &&
      order.includes(live.defaultID as TWorkspaceID)
    ? live.defaultID as TWorkspaceID
    : order[0];
  const selectedWs = asWorkspaceId(selected.workspaceId);
  // Tabs of a workspace past the limit go to the default one.
  for (const window of windows) {
    for (const tab of window.tabs) {
      if (tab.workspaceId && !order.includes(tab.workspaceId)) {
        tab.workspaceId = defaultID;
      }
    }
  }
  file.workspaceState = {
    workspaces,
    order,
    defaultID,
    currentWorkspaceId: selectedWs && order.includes(selectedWs)
      ? selectedWs
      : defaultID,
  };
  return file;
}

/** Reads the workspace store pref (`floorp.workspaces.v4.store`). */
export function parseLiveWorkspaces(json: string): LiveWorkspaces {
  const live: LiveWorkspaces = {
    defaultID: null,
    order: [],
    workspaces: new Map(),
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return live;
  }
  if (typeof parsed !== "object" || parsed === null) return live;
  const store = parsed as Record<string, unknown>;
  if (typeof store.defaultID === "string") live.defaultID = store.defaultID;
  if (Array.isArray(store.order)) {
    live.order = store.order.filter((x): x is string => typeof x === "string");
  }
  if (Array.isArray(store.data)) {
    for (const item of store.data) {
      if (!Array.isArray(item) || typeof item[0] !== "string") continue;
      const ws = (item[1] ?? {}) as Record<string, unknown>;
      live.workspaces.set(item[0], {
        name: typeof ws.name === "string" ? ws.name : "",
        icon: typeof ws.icon === "string" ? ws.icon : null,
        userContextId: Number.isSafeInteger(ws.userContextId)
          ? Number(ws.userContextId)
          : 0,
      });
    }
  }
  return live;
}
