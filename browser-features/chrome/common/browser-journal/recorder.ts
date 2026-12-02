// SPDX-License-Identifier: MPL-2.0

/**
 * Turns one browser window's tab activity into journal events. DRAFT.
 * Nothing here waits for hosigraph: `record` only queues.
 */

import type {
  BrowserJournalService,
  TabJournalEvent,
} from "#modules/common/journal/types.ts";
import { journalKey, shouldRecordUrl } from "#modules/common/journal/ops.ts";
import { WORKSPACE_TAB_ATTRIBUTION_ID } from "../workspaces/utils/workspaces-static-names.ts";
import {
  type JournalBrowserElement,
  type JournalGBrowser,
  type JournalTabsProgressListener,
  type JournalTabState,
  LOCATION_CHANGE_SAME_DOCUMENT,
  type SessionStoreLike,
} from "./types.ts";

const gb = (): JournalGBrowser => gBrowser as unknown as JournalGBrowser;

export const TAB_KEY_VALUE = "floorpJournalTab";
/** How long after a tab opens its lazy state is read (setTabState is async). */
const PENDING_LOOK_MS = 1500;
const TITLE_DEBOUNCE_MS = 1000;
const REATTACH_MS = 60_000;
const LOG = "[BrowserJournal]";

function newUuid(): string {
  return Services.uuid.generateUUID().toString().slice(1, -1);
}

function baseDomainOf(uri: nsIURI): string {
  try {
    return Services.eTLD.getBaseDomain(uri);
  } catch {
    // An IP address, localhost, a file: URL: no base domain.
    return "";
  }
}

export class JournalRecorder {
  #journal: BrowserJournalService;
  #sessionStore: SessionStoreLike;
  #windowKey = newUuid();
  #tabs = new WeakMap<XULElement, JournalTabState>();
  /**
   * A title seen but not yet written: which visit it belongs to is fixed when
   * it is seen, so a tab that moves on (or closes) within the debounce still
   * gives the right page its title.
   */
  #pendingTitles = new WeakMap<
    XULElement,
    { visitKey: string; title: string; timer: number }
  >();
  #mutationObserver: MutationObserver | null = null;
  #cleanups: (() => void)[] = [];

  constructor(journal: BrowserJournalService, sessionStore: SessionStoreLike) {
    this.#journal = journal;
    this.#sessionStore = sessionStore;
  }

  start(): void {
    const container = gb().tabContainer;
    const on = (type: string, fn: (e: Event) => void) => {
      container.addEventListener(type, fn);
      this.#cleanups.push(() => container.removeEventListener(type, fn));
    };
    on("TabOpen", (e) => this.#onOpen(e.target as XULElement));
    on("SSTabRestoring", (e) => this.#onRestoring(e.target as XULElement));
    on("TabClose", (e) => {
      // A tab moved to another window is closed here with `adoptedBy`: it
      // lives on there (with its key), so it is not a closed tab.
      const detail = (e as CustomEvent<{ adoptedBy?: unknown } | null>).detail;
      this.#onClose(e.target as XULElement, Boolean(detail?.adoptedBy));
    });
    on("TabMove", (e) => this.#onMove(e.target as XULElement));
    on("TabPinned", (e) => this.#onPinned(e.target as XULElement, true));
    on("TabUnpinned", (e) => this.#onPinned(e.target as XULElement, false));
    on("TabAttrModified", (e) => {
      const changed = (e as CustomEvent<{ changed: string[] }>).detail?.changed;
      if (changed?.includes("label")) this.#onTitle(e.target as XULElement);
    });

    // Moving a tab between workspaces changes one attribute on the tab.
    this.#mutationObserver = new MutationObserver((records) => {
      for (const r of records) this.#onWorkspaceAttr(r.target as XULElement);
    });
    this.#mutationObserver.observe(container, {
      subtree: true,
      attributes: true,
      attributeFilter: [WORKSPACE_TAB_ATTRIBUTION_ID],
    });

    const progress: JournalTabsProgressListener = {
      onLocationChange: (
        browser: JournalBrowserElement,
        webProgress: nsIWebProgress,
        _request: nsIRequest,
        location: nsIURI,
        flags: number,
      ) => {
        if (!webProgress.isTopLevel) return;
        if (flags & LOCATION_CHANGE_SAME_DOCUMENT) return;
        const tab = gb().getTabForBrowser(browser);
        if (tab) this.#onNavigate(tab, location);
      },
    };
    gb().addTabsProgressListener(progress);
    this.#cleanups.push(() => gb().removeTabsProgressListener(progress));

    for (const tab of gb().tabs) this.#onOpen(tab);

    // SessionStore.setTabState (a backup's restore) replaces a tab's custom
    // values, and gives them back to us (SSTabRestoring) only when the lazy
    // tab is first selected. Put missing keys back now and then, and before
    // the last session save at quit.
    const timer = setInterval(() => this.#reattachKeys(), REATTACH_MS);
    const quitObserver = { observe: () => this.#reattachKeys() };
    Services.obs.addObserver(quitObserver, "quit-application-requested");
    this.#cleanups.push(() => {
      clearInterval(timer);
      Services.obs.removeObserver(quitObserver, "quit-application-requested");
    });
  }

  #reattachKeys(): void {
    for (const tab of gb().tabs) {
      const state = this.#tabs.get(tab);
      if (!state) continue;
      if (
        this.#sessionStore.getCustomTabValue(tab, TAB_KEY_VALUE) !==
          state.tabKey
      ) {
        this.#sessionStore.setCustomTabValue(tab, TAB_KEY_VALUE, state.tabKey);
      }
      // A lazy tab whose state was not there yet when it opened.
      this.#adoptPending(tab);
    }
  }

  stop(): void {
    this.#mutationObserver?.disconnect();
    for (const fn of this.#cleanups.splice(0)) fn();
  }

  /** The tab keys of this window's tabs: the watchdog skips those. */
  openTabKeys(): Set<string> {
    const keys = new Set<string>();
    for (const tab of gb().tabs) {
      const state = this.#tabs.get(tab);
      if (state) keys.add(state.tabKey);
    }
    return keys;
  }

  #record(event: TabJournalEvent): void {
    try {
      this.#journal.record(event);
    } catch (e) {
      console.error(LOG, "record", e);
    }
  }

  #workspaceOf(tab: XULElement): string | null {
    return tab.getAttribute(WORKSPACE_TAB_ATTRIBUTION_ID) || null;
  }

  #indexOf(tab: XULElement): number {
    return (tab as XULElement & { _tPos?: number })._tPos ?? 0;
  }

  #onOpen(tab: XULElement): void {
    if (this.#tabs.has(tab)) return;
    // "Duplicate Tab" copies the custom values, key included: a key that a
    // live tab of this window already has is not this tab's.
    const found = this.#sessionStore.getCustomTabValue(tab, TAB_KEY_VALUE);
    const stored = found && !this.#keyInUse(found, tab) ? found : "";
    const tabKey = stored || journalKey.tab(newUuid());
    if (!stored) {
      this.#sessionStore.setCustomTabValue(tab, TAB_KEY_VALUE, tabKey);
    }
    const state: JournalTabState = {
      tabKey,
      stayKey: journalKey.stay(newUuid()),
      visitKey: null,
      workspaceId: this.#workspaceOf(tab),
    };
    this.#tabs.set(tab, state);
    this.#record({
      kind: "tab-open",
      at: Date.now(),
      tabKey,
      stayKey: state.stayKey,
      workspaceId: state.workspaceId,
      windowKey: this.#windowKey,
      index: this.#indexOf(tab),
      pinned: Boolean((tab as XULElement & { pinned?: boolean }).pinned),
      resumed: Boolean(stored),
    });
    // Its state is set right after it opens (setTabState): look once it is.
    setTimeout(() => this.#adoptPending(tab), PENDING_LOOK_MS);
  }

  /**
   * A tab waiting to be restored (lazy: a backup's or the journal's restore,
   * or a session restored on demand) loads nothing until it is selected, so
   * no navigation tells us its pages. Read them from SessionStore instead, so
   * the journal knows the tab (and can bring it back) before it is ever shown.
   */
  #adoptPending(tab: XULElement): void {
    const state = this.#tabs.get(tab);
    if (!state || state.visitKey || tab.getAttribute("pending") !== "true") {
      return;
    }
    let entries: { url?: unknown; title?: unknown }[] = [];
    let index = 0;
    try {
      const parsed = JSON.parse(this.#sessionStore.getTabState(tab)) as {
        entries?: { url?: unknown; title?: unknown }[];
        index?: unknown;
      };
      entries = Array.isArray(parsed.entries) ? parsed.entries : [];
      index = typeof parsed.index === "number" ? parsed.index : entries.length;
    } catch {
      return;
    }
    // Up to the entry shown (index is 1-based), oldest first, in order.
    const pages = entries.slice(0, Math.max(1, index)).filter((e) =>
      typeof e.url === "string" && shouldRecordUrl(e.url)
    );
    const now = Date.now();
    pages.forEach((page, i) => {
      const url = page.url as string;
      let uri: nsIURI | null = null;
      try {
        uri = Services.io.newURI(url);
      } catch {
        return;
      }
      const visitKey = journalKey.visit(newUuid());
      this.#record({
        kind: "navigate",
        at: now - (pages.length - 1 - i),
        tabKey: state.tabKey,
        prevVisitKey: state.visitKey,
        visitKey,
        url,
        title: typeof page.title === "string" ? page.title : "",
        baseDomain: baseDomainOf(uri),
        userContextId:
          (tab as XULElement & { userContextId?: number }).userContextId ?? 0,
      });
      state.visitKey = visitKey;
    });
  }

  /**
   * SessionStore restores a tab's custom values after TabOpen. When the tab
   * turns out to be one the journal knew, end the stay just written for the
   * fresh key and start one under the old key.
   * TODO: the fresh `tab` entity stays behind with no stay; collapse this by
   * deferring TabOpen during a restore.
   */
  #keyInUse(key: string, except: XULElement): boolean {
    for (const other of gb().tabs) {
      if (other !== except && this.#tabs.get(other)?.tabKey === key) {
        return true;
      }
    }
    return false;
  }

  #onRestoring(tab: XULElement): void {
    const state = this.#tabs.get(tab);
    const found = this.#sessionStore.getCustomTabValue(tab, TAB_KEY_VALUE);
    // SessionStore.setTabState (a backup's restore, #3159) replaces the
    // tab's custom values: put this tab's key back. The same when what it
    // brought is a key another live tab has.
    if (state && (!found || this.#keyInUse(found, tab))) {
      this.#sessionStore.setCustomTabValue(tab, TAB_KEY_VALUE, state.tabKey);
      return;
    }
    const stored = found;
    if (!stored || !state || state.tabKey === stored) return;
    const at = Date.now();
    this.#record({
      kind: "tab-close",
      at,
      tabKey: state.tabKey,
      stayKey: state.stayKey,
      visitKey: state.visitKey,
    });
    this.#tabs.delete(tab);
    this.#onOpen(tab);
  }

  #onClose(tab: XULElement, moved = false): void {
    this.#flushTitle(tab);
    const state = this.#tabs.get(tab);
    if (!state) return;
    this.#tabs.delete(tab);
    this.#record({
      kind: "tab-close",
      at: Date.now(),
      tabKey: state.tabKey,
      stayKey: state.stayKey,
      visitKey: state.visitKey,
      moved,
    });
  }

  #onMove(tab: XULElement): void {
    const state = this.#tabs.get(tab);
    if (!state) return;
    this.#record({
      kind: "tab-move",
      at: Date.now(),
      stayKey: state.stayKey,
      index: this.#indexOf(tab),
    });
  }

  #onPinned(tab: XULElement, pinned: boolean): void {
    const state = this.#tabs.get(tab);
    if (!state) return;
    this.#record({
      kind: "tab-pinned",
      at: Date.now(),
      tabKey: state.tabKey,
      pinned,
    });
  }

  #onWorkspaceAttr(tab: XULElement): void {
    const state = this.#tabs.get(tab);
    const workspaceId = this.#workspaceOf(tab);
    if (!state || !workspaceId || workspaceId === state.workspaceId) return;
    const newStayKey = journalKey.stay(newUuid());
    this.#record({
      kind: "tab-workspace-change",
      at: Date.now(),
      tabKey: state.tabKey,
      oldStayKey: state.stayKey,
      newStayKey,
      workspaceId,
      windowKey: this.#windowKey,
      index: this.#indexOf(tab),
    });
    state.stayKey = newStayKey;
    state.workspaceId = workspaceId;
  }

  #onNavigate(tab: XULElement, location: nsIURI): void {
    this.#flushTitle(tab);
    const state = this.#tabs.get(tab);
    if (!state) return;
    if (!shouldRecordUrl(location.spec)) {
      // Not written (about:, chrome:, …): end the visit before it, keep no key.
      if (state.visitKey) {
        this.#record({
          kind: "visit-end",
          at: Date.now(),
          visitKey: state.visitKey,
        });
      }
      state.visitKey = null;
      return;
    }
    const visitKey = journalKey.visit(newUuid());
    this.#record({
      kind: "navigate",
      at: Date.now(),
      tabKey: state.tabKey,
      prevVisitKey: state.visitKey,
      visitKey,
      url: location.spec,
      // Not contentTitle: at this point it can still be the previous page's.
      // The page's own title arrives as a title event.
      title: "",
      baseDomain: baseDomainOf(location),
      userContextId:
        (tab as XULElement & { userContextId?: number }).userContextId ?? 0,
    });
    state.visitKey = visitKey;
  }

  #onTitle(tab: XULElement): void {
    const state = this.#tabs.get(tab);
    if (!state?.visitKey) return;
    // The document's own title, not the tab's label: while a tab starts to
    // load the next page its label shows the new URL before the location
    // changes, and that URL would be taken for the old page's title.
    const browser =
      (tab as XULElement & { linkedBrowser?: JournalBrowserElement })
        .linkedBrowser;
    // An error page ("Problem loading page", a certificate warning) stands in
    // for the page: its title is not the page's, so it is not written.
    if (browser?.documentURI?.spec.startsWith("about:")) return;
    const title = browser?.contentTitle ?? "";
    if (!title) return;
    const pending = this.#pendingTitles.get(tab);
    if (pending) clearTimeout(pending.timer);
    const visitKey = state.visitKey;
    this.#pendingTitles.set(tab, {
      visitKey,
      title,
      timer: setTimeout(() => this.#flushTitle(tab), TITLE_DEBOUNCE_MS),
    });
  }

  /** Writes the title waiting for this tab now (before it moves on or closes). */
  #flushTitle(tab: XULElement): void {
    const pending = this.#pendingTitles.get(tab);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.#pendingTitles.delete(tab);
    this.#record({
      kind: "title",
      at: Date.now(),
      visitKey: pending.visitKey,
      title: pending.title,
    });
  }
}
