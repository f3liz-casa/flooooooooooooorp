// SPDX-License-Identifier: MPL-2.0

/** What the recorder keeps for each tab of its window. */
export type JournalTabState = {
  tabKey: string;
  /** The stay (tab × workspace interval) that is open now. */
  stayKey: string;
  /** The visit (one navigation) that is open now. */
  visitKey: string | null;
  workspaceId: string | null;
};

/** The part of SessionStore the recorder uses. */
export interface SessionStoreLike {
  getCustomTabValue(tab: XULElement, key: string): string;
  setCustomTabValue(tab: XULElement, key: string, value: string): void;
  readonly promiseAllWindowsRestored: Promise<void>;
}

/** A tab's browser, as the journal reads it. */
export type JournalBrowserElement = XULBrowserElement & {
  contentTitle?: string;
  /** The document shown: `about:neterror…` when the page failed to load. */
  documentURI?: { spec: string } | null;
};

/** `gBrowser.addTabsProgressListener` passes the browser first. */
export interface JournalTabsProgressListener {
  onLocationChange(
    browser: JournalBrowserElement,
    webProgress: nsIWebProgress,
    request: nsIRequest,
    location: nsIURI,
    flags: number,
  ): void;
}

/** The part of gBrowser the journal uses. */
export interface JournalGBrowser {
  readonly tabs: XULElement[];
  readonly tabContainer: XULElement;
  getTabForBrowser(browser: JournalBrowserElement): XULElement | null;
  addTabsProgressListener(listener: JournalTabsProgressListener): void;
  removeTabsProgressListener(listener: JournalTabsProgressListener): void;
  addTab(
    url: string,
    options: {
      createLazyBrowser: boolean;
      lazyTabTitle: string;
      triggeringPrincipal: unknown;
    },
  ): XULElement;
}

/** nsIWebProgressListener.LOCATION_CHANGE_SAME_DOCUMENT */
export const LOCATION_CHANGE_SAME_DOCUMENT = 0x1;

/** How a moment of the journal comes back (backup-file.ts). */
export type RestoreHow = "replace" | "add";

/** The workspace store as it is now, read from its pref. */
export type LiveWorkspaces = {
  defaultID: string | null;
  order: string[];
  workspaces: Map<
    string,
    { name: string; icon: string | null; userContextId: number }
  >;
};

/** What a journal restore answers (the backup restore's result). */
export type JournalRestoreResult = {
  success: boolean;
  error?: string;
  skippedCount?: number;
  /** Tabs in the file handed to the backup restore. */
  tabCount?: number;
};

/** On the browser window, for the settings page (NRJournal actor). */
export interface BrowserJournalFuncs {
  restoreAt(
    at: number,
    how: RestoreHow,
    workspaceId?: string,
  ): Promise<JournalRestoreResult>;
}
