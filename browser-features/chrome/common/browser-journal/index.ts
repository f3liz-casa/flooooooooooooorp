// SPDX-License-Identifier: MPL-2.0

/**
 * Browser journal ("ブラウザー日記"), chrome side. DRAFT, behind the pref
 * `floorp.journal.enabled` (off by default).
 *
 * Each browser window records its tabs into HosigraphJournal (ESM), and the
 * first window runs the startup check: when far fewer tabs came back than the
 * last checkpoint held, offer to bring the rest back.
 */

import { noraComponent, NoraComponentBase } from "#features-chrome/utils/base";
import { watchdogVerdict } from "#modules/common/journal/ops.ts";
import type { BrowserJournalService } from "#modules/common/journal/types.ts";
import i18next from "i18next";
import { onCleanup } from "solid-js";
import {
  pagesToBackupFile,
  parseLiveWorkspaces,
  snapshotToBackupFile,
} from "./backup-file.ts";
import { JournalRecorder, TAB_KEY_VALUE } from "./recorder.ts";
import { removedWorkspaces } from "./removed-workspaces.ts";
import type {
  BrowserJournalFuncs,
  JournalRestoreResult,
  RemovedWorkspace,
  RestoreRequest,
  SessionStoreLike,
} from "./types.ts";

const LOG = "[BrowserJournal]";
const NOTIFICATION_ID = "floorp-journal-restore";
const WORKSPACE_STORE_PREF = "floorp.workspaces.v4.store";

type NotificationBox = {
  PRIORITY_WARNING_MEDIUM: number;
  appendNotification(
    id: string,
    options: { label: string; priority: number },
    buttons: { label: string; callback: () => boolean | void }[],
  ): Promise<unknown>;
};

function t(
  key: string,
  fallback: string,
  vars?: Record<string, number>,
): string {
  const full = `browserJournal.${key}`;
  const text = i18next.t(full, vars);
  return text === full ? fallback : text;
}

function countBrowserTabs(): number {
  let n = 0;
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    const w = win as Window & { gBrowser?: { tabs: unknown[] } };
    n += w.gBrowser?.tabs.length ?? 0;
  }
  return n;
}

// Plain functions, not methods: @noraComponent calls init() on an instance
// that private (#) methods do not recognise.
async function startupCheck(
  journal: BrowserJournalService,
  sessionStore: SessionStoreLike,
): Promise<void> {
  try {
    // Read the last checkpoint before init() ends its stays.
    const last = await journal.lastCheckpoint();
    await journal.init();
    if (!last) return;
    // Only a browser that reopens the last session can fail to: one that
    // starts fresh lets the old tabs go on purpose.
    if (Services.prefs.getIntPref("browser.startup.page", 1) !== 3) return;
    await sessionStore.promiseAllWindowsRestored;
    const verdict = watchdogVerdict(last.tabCount, countBrowserTabs());
    if (verdict.kind !== "offer-restore") return;

    const box = (gBrowser as unknown as {
      getNotificationBox(): NotificationBox;
    }).getNotificationBox();
    await box.appendNotification(
      NOTIFICATION_ID,
      {
        label: t(
          "restoreOffer",
          `Only ${verdict.restored} of ${verdict.expected} tabs came back. Restore the rest?`,
          { expected: verdict.expected, restored: verdict.restored },
        ),
        priority: box.PRIORITY_WARNING_MEDIUM,
      },
      [{
        label: t("restoreButton", "Restore"),
        callback: () => {
          // The tabs that did not come back, into their own workspaces,
          // next to the ones that did. Nothing is closed.
          void restoreFromJournal(journal, sessionStore, {
            at: last.at,
            how: "add",
          });
        },
      }],
    );
  } catch (e) {
    console.error(LOG, "startup check", e);
  }
}

/** Every tab open now, in every window: its journal key and its address. */
function openTabs(sessionStore: SessionStoreLike): {
  keys: Set<string>;
  urls: Set<string>;
} {
  const keys = new Set<string>();
  const urls = new Set<string>();
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    const w = win as Window & {
      gBrowser?: {
        tabs: (XULElement & { linkedBrowser?: { currentURI?: nsIURI } })[];
      };
    };
    for (const tab of w.gBrowser?.tabs ?? []) {
      const key = sessionStore.getCustomTabValue(tab, TAB_KEY_VALUE);
      if (key) keys.add(key);
      const spec = tab.linkedBrowser?.currentURI?.spec;
      if (spec) urls.add(spec);
    }
  }
  return { keys, urls };
}

type RestoreFileFunc = (
  file: unknown,
  options?: { additive?: boolean },
) => Promise<unknown>;

function restoreFileFunc(): RestoreFileFunc | null {
  const funcs = (window as Window & {
    workspacesBackupFuncs?: { restoreFile?: RestoreFileFunc };
  }).workspacesBackupFuncs;
  return typeof funcs?.restoreFile === "function"
    ? funcs.restoreFile.bind(funcs)
    : null;
}

const workspacesEnabled = (): boolean =>
  Services.prefs.getBoolPref("floorp.workspaces.enabled", true);

/**
 * Brings tabs of the journal back through the workspace backup's restore
 * (#3159): the journal says what was open, the backup restore opens it.
 * `add` puts them next to what is open, each into its own workspace; tabs
 * whose page is open already are left out. `replace` makes the browser what
 * it was at `at` (the backup restore keeps a copy of what is open first).
 */
async function restoreFromJournal(
  journal: BrowserJournalService,
  sessionStore: SessionStoreLike,
  request: RestoreRequest,
): Promise<JournalRestoreResult> {
  const restoreFile = restoreFileFunc();
  if (!restoreFile) return { success: false, error: "backup-unavailable" };
  let snapshot;
  try {
    snapshot = await journal.stateAt(request.at);
  } catch (e) {
    console.error(LOG, "reading the moment to restore", e);
    return { success: false, error: "journal-unavailable" };
  }
  const add = request.how === "add";
  const open = add ? openTabs(sessionStore) : null;
  const file = snapshotToBackupFile(snapshot, {
    how: request.how,
    live: parseLiveWorkspaces(
      Services.prefs.getStringPref(WORKSPACE_STORE_PREF, "{}"),
    ),
    workspacesEnabled: workspacesEnabled(),
    onlyWorkspaceId: request.workspaceId,
    onlyTabKeys: request.tabKeys ? new Set(request.tabKeys) : undefined,
    skipTab: open
      ? (tab) =>
        open.keys.has(tab.tabKey) ||
        open.urls.has(tab.history[tab.history.length - 1].url)
      : undefined,
  });
  if (!file) return { success: false, error: "nothing-to-restore" };
  const tabCount = file.windows.reduce((n, w) => n + w.tabs.length, 0);
  let result: JournalRestoreResult;
  try {
    result = await restoreFile(file, { additive: add }) as JournalRestoreResult;
  } catch (e) {
    console.error(LOG, "restore", e);
    return { success: false, error: String(e), tabCount };
  }
  if (result.success && request.tabKeys) {
    // Brought back: no longer listed among the lost tabs.
    journal.record({
      kind: "tabs-restored",
      at: Date.now(),
      tabKeys: request.tabKeys,
    });
  }
  return { ...result, tabCount };
}

/** Opens pages (a topic, search results) in a new workspace of their own. */
async function openPages(
  name: string,
  pages: { url: string; title: string }[],
): Promise<JournalRestoreResult> {
  const restoreFile = restoreFileFunc();
  if (!restoreFile) return { success: false, error: "backup-unavailable" };
  const file = pagesToBackupFile(
    name,
    pages,
    workspacesEnabled(),
    Services.uuid.generateUUID().toString().slice(1, -1),
  );
  if (!file) return { success: false, error: "nothing-to-restore" };
  try {
    const result = await restoreFile(file, {
      additive: true,
    }) as JournalRestoreResult;
    return { ...result, tabCount: pages.length };
  } catch (e) {
    console.error(LOG, "open pages", e);
    return { success: false, error: String(e) };
  }
}

/** Shows a workspace (after a restore, from the page's "open" link). */
function showWorkspaceNamed(name: string): boolean {
  try {
    const store = JSON.parse(
      Services.prefs.getStringPref(WORKSPACE_STORE_PREF, "{}"),
    ) as { data?: [string, { name?: string }][] };
    const hit = store.data?.find(([, ws]) => ws?.name === name);
    const funcs = (window as Window & {
      workspacesFuncs?: { changeWorkspace(id: string): void };
    }).workspacesFuncs;
    if (!hit || !funcs) return false;
    funcs.changeWorkspace(hit[0]);
    return true;
  } catch (e) {
    console.error(LOG, "show workspace", e);
    return false;
  }
}

/** Deleted workspaces for the workspace panel; [] when they cannot be read. */
async function listRemovedWorkspaces(
  journal: BrowserJournalService,
  hiddenIds: string[],
): Promise<RemovedWorkspace[]> {
  try {
    return removedWorkspaces(
      await journal.losses(7),
      parseLiveWorkspaces(
        Services.prefs.getStringPref(WORKSPACE_STORE_PREF, "{}"),
      ),
      new Set(hiddenIds),
    );
  } catch (e) {
    console.error(LOG, "deleted workspaces", e);
    return [];
  }
}

@noraComponent(import.meta.hot)
export default class BrowserJournal extends NoraComponentBase {
  init(): void {
    const { PrivateBrowsingUtils } = ChromeUtils.importESModule(
      "resource://gre/modules/PrivateBrowsingUtils.sys.mjs",
    );
    if (PrivateBrowsingUtils.isWindowPrivate(window)) return;

    let journal: BrowserJournalService;
    let sessionStore: SessionStoreLike;
    try {
      journal = (ChromeUtils.importESModule(
        "resource://noraneko/modules/journal/HosigraphJournal.sys.mjs",
      ) as { HosigraphJournal: BrowserJournalService }).HosigraphJournal;
      if (!journal.enabled) return;
      (ChromeUtils.importESModule(
        "resource://noraneko/modules/journal/JournalSanitizer.sys.mjs",
      ) as { JournalSanitizer: { register(): void } }).JournalSanitizer
        .register();
      sessionStore = (ChromeUtils.importESModule(
        "moz-src:///browser/components/sessionstore/SessionStore.sys.mjs",
      ) as { SessionStore: SessionStoreLike }).SessionStore;
    } catch (e) {
      console.error(LOG, "cannot load the journal", e);
      return;
    }

    const recorder = new JournalRecorder(journal, sessionStore);
    recorder.start();
    onCleanup(() => recorder.stop());

    // For the settings page's time machine (NRJournal actor), and the
    // workspace panel's list of deleted workspaces.
    const funcs: BrowserJournalFuncs = {
      restore: (request) => restoreFromJournal(journal, sessionStore, request),
      openPages,
      showWorkspaceNamed,
      removedWorkspaces: (hiddenIds) =>
        listRemovedWorkspaces(journal, hiddenIds),
    };
    (window as Window & { browserJournalFuncs?: BrowserJournalFuncs })
      .browserJournalFuncs = funcs;

    if (journal.claimStartupCheck()) {
      void startupCheck(journal, sessionStore);
    } else {
      void journal.init();
    }
  }
}
