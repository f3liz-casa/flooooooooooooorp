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
import type {
  BrowserJournalService,
  JournalTab,
} from "#modules/common/journal/types.ts";
import i18next from "i18next";
import { onCleanup } from "solid-js";
import { JournalRecorder } from "./recorder.ts";
import type { JournalGBrowser, SessionStoreLike } from "./types.ts";

const LOG = "[BrowserJournal]";
const NOTIFICATION_ID = "floorp-journal-restore";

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
  recorder: JournalRecorder,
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
          void restore(journal, last.at, recorder.openTabKeys());
        },
      }],
    );
  } catch (e) {
    console.error(LOG, "startup check", e);
  }
}

async function restore(
  journal: BrowserJournalService,
  at: number,
  open: Set<string>,
): Promise<void> {
  let tabs: JournalTab[];
  try {
    tabs = await journal.tabsAt(at);
  } catch (e) {
    console.error(LOG, "reading the tabs to restore", e);
    return;
  }
  for (const tab of tabs) {
    if (open.has(tab.tabKey)) continue;
    // Lazy: nothing loads until the tab is selected, so 200 tabs are cheap.
    (gBrowser as unknown as JournalGBrowser).addTab(tab.url, {
      createLazyBrowser: true,
      lazyTabTitle: tab.title,
      triggeringPrincipal: Services.scriptSecurityManager
        .getSystemPrincipal(),
    });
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

    if (journal.claimStartupCheck()) {
      void startupCheck(journal, sessionStore, recorder);
    } else {
      void journal.init();
    }
  }
}
