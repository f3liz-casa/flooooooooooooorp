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
