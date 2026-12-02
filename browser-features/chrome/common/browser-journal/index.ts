// SPDX-License-Identifier: MPL-2.0

/**
 * Browser journal ("ブラウザ日記"), chrome side. DRAFT, behind the pref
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
import { parseLiveWorkspaces, snapshotToBackupFile } from "./backup-file.ts";
import { JournalRecorder, TAB_KEY_VALUE } from "./recorder.ts";
import type {
  BrowserJournalFuncs,
  JournalRestoreResult,
  RestoreHow,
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
          // The whole browser as it was at the checkpoint; the backup
          // restore keeps a copy of what is open now, so it can be undone.
          void restoreAt(journal, sessionStore, last.at, "replace");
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

/**
 * Brings a moment of the journal back through the workspace backup's restore
 * (#3159): the journal says what was open, the backup restore opens it.
 */
async function restoreAt(
  journal: BrowserJournalService,
  sessionStore: SessionStoreLike,
  at: number,
  how: RestoreHow,
  workspaceId?: string,
): Promise<JournalRestoreResult> {
  const funcs = (window as Window & {
    workspacesBackupFuncs?: { restoreFile?(file: unknown): Promise<unknown> };
  }).workspacesBackupFuncs;
  if (typeof funcs?.restoreFile !== "function") {
    return { success: false, error: "backup-unavailable" };
  }
  let snapshot;
  try {
    snapshot = await journal.stateAt(at);
  } catch (e) {
    console.error(LOG, "reading the moment to restore", e);
    return { success: false, error: "journal-unavailable" };
  }
  const open = how === "add" ? openTabs(sessionStore) : null;
  const file = snapshotToBackupFile(snapshot, {
    how,
    live: parseLiveWorkspaces(
      Services.prefs.getStringPref(WORKSPACE_STORE_PREF, "{}"),
    ),
    workspacesEnabled: Services.prefs.getBoolPref(
      "floorp.workspaces.enabled",
      true,
    ),
    onlyWorkspaceId: workspaceId,
    skipTab: open
      ? (tab) =>
        open.keys.has(tab.tabKey) ||
        open.urls.has(tab.history[tab.history.length - 1].url)
      : undefined,
  });
  if (!file) return { success: false, error: "nothing-to-restore" };
  const tabCount = file.windows.reduce((n, w) => n + w.tabs.length, 0);
  try {
    const result = await funcs.restoreFile(file) as JournalRestoreResult;
    return { ...result, tabCount };
  } catch (e) {
    console.error(LOG, "restore", e);
    return { success: false, error: String(e), tabCount };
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

    // For the settings page's time machine (NRJournal actor).
    const funcs: BrowserJournalFuncs = {
      restoreAt: (at, how, workspaceId) =>
        restoreAt(journal, sessionStore, at, how, workspaceId),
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
