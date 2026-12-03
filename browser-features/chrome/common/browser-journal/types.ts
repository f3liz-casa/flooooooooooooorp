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
  /** The tab's state as JSON: its back/forward entries, even while lazy. */
  getTabState(tab: XULElement): string;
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
  restoredCount?: number;
  /** Tabs in the file handed to the backup restore. */
  tabCount?: number;
};

/** What to bring back from the journal. */
export type RestoreRequest = {
  /** The moment: its tabs are read as they were then. */
  at: number;
  how: RestoreHow;
  /** Only the tabs of this workspace. */
  workspaceId?: string;
  /** Only these tabs (a loss); they are then marked as brought back. */
  tabKeys?: string[];
};

/** On the browser window, for the settings page (NRJournal actor). */
export interface BrowserJournalFuncs {
  restore(request: RestoreRequest): Promise<JournalRestoreResult>;
  openPages(
    name: string,
    pages: { url: string; title: string }[],
  ): Promise<JournalRestoreResult>;
  showWorkspaceNamed(name: string): boolean;
  /**
   * Workspaces deleted in the last week whose tabs the journal has, newest
   * first, leaving out the ids in `hiddenIds` (archived ones).
   */
  removedWorkspaces(hiddenIds: string[]): Promise<RemovedWorkspace[]>;
}

/** A deleted workspace the journal can bring back (removed-workspaces.ts). */
export type RemovedWorkspace = {
  /** The id it had. */
  workspaceId: string;
  /** Its name, by the journal; "" when it never had one recorded. */
  name: string;
  icon: string;
  tabCount: number;
  /** When it was deleted. */
  removedAt: number;
  /** A moment that still has its tabs: just before it was deleted. */
  at: number;
  tabKeys: string[];
};
