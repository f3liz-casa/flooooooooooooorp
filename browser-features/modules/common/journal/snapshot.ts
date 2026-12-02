// SPDX-License-Identifier: MPL-2.0

/**
 * "What was open at time T": the queries the time machine sends, and how their
 * rows become a JournalSnapshot. Pure, so it can be tested without hosigraph.
 *
 * The snapshot is the journal's half of a restore. The other half, turning it
 * into tabs, is the workspace backup's restore (#3159), which already knows how
 * to do that safely; see chrome/common/browser-journal/backup-file.ts.
 */

import type {
  JournalHistoryEntry,
  JournalQuery,
  JournalSnapshot,
  JournalSnapshotTab,
  JournalSnapshotWorkspace,
} from "./types.ts";

/** "Not ended yet": a stay with no `stay/until` reads as ending at the far future. */
const OPEN_END = Number.MAX_SAFE_INTEGER;

/** A tab keeps at most this many pages of its back/forward list. */
export const MAX_HISTORY_ENTRIES = 50;

const OPEN_STAY = `[?s :stay/from ?f] [(<= ?f ?t)]
        [(get-else $ ?s :stay/until ${OPEN_END}) ?u] [(> ?u ?t)]
        [?s :stay/tab ?tab]`;

const VISIT_UP_TO_T = `[?v :visit/tab ?tab] [?v :visit/at ?vat] [(<= ?vat ?t)]`;

/**
 * The queries for one snapshot, sent in one `query-many`:
 * 0 visits, 1 windows, 2 workspaces of the tabs, 3 containers, 4 pinned tabs,
 * 5 every named workspace.
 */
export function snapshotQueries(at: number): JournalQuery[] {
  const t: JournalQuery["inputs"] = [["scalar", at]];
  return [
    {
      q: `[:find ?tab ?idx ?v ?url ?title ?vat
 :in $ ?t
 :where ${OPEN_STAY} [?s :stay/index ?idx]
        ${VISIT_UP_TO_T} [?v :visit/url ?url]
        [(get-else $ ?v :visit/title "") ?title]]`,
      inputs: t,
      columns: [
        ["entity"],
        ["attr", "stay/index"],
        ["entity"],
        ["attr", "visit/url"],
        ["attr", "visit/title"],
        ["attr", "visit/at"],
      ],
    },
    {
      q: `[:find ?tab ?win :in $ ?t :where ${OPEN_STAY} [?s :stay/window ?win]]`,
      inputs: t,
      columns: [["entity"], ["attr", "stay/window"]],
    },
    {
      q: `[:find ?tab ?ws :in $ ?t :where ${OPEN_STAY} [?s :stay/ws ?ws]]`,
      inputs: t,
      columns: [["entity"], ["entity"]],
    },
    {
      q: `[:find ?v ?cid :in $ ?t
 :where ${OPEN_STAY} ${VISIT_UP_TO_T}
        [?v :visit/container ?c] [?c :ctr/id ?cid]]`,
      inputs: t,
      columns: [["entity"], ["attr", "ctr/id"]],
    },
    {
      q: `[:find ?tab :in $ ?t :where ${OPEN_STAY} [?tab :tab/pinned true]]`,
      inputs: t,
      columns: [["entity"]],
    },
    {
      q: `[:find ?w ?name ?icon ?ctr
 :where [?w :ws/name ?name]
        [(get-else $ ?w :ws/icon "") ?icon]
        [(get-else $ ?w :ws/container 0) ?ctr]]`,
      columns: [
        ["entity"],
        ["attr", "ws/name"],
        ["attr", "ws/icon"],
        ["attr", "ws/container"],
      ],
    },
  ];
}

/**
 * Stays opened before `start` (this session) and never ended: left by a
 * session that did not quit cleanly. One row per stay: the stay, its start.
 */
export function leftoverStaysQuery(start: number): JournalQuery {
  return {
    q: `[:find ?s ?f :in $ ?start
 :where [?s :stay/from ?f] [(< ?f ?start)]
        [(get-else $ ?s :stay/until -1) ?u] [(= ?u -1)]]`,
    inputs: [["scalar", start]],
    columns: [["entity"], ["attr", "stay/from"]],
  };
}

/**
 * When each leftover stay ends: just after the last sign of life of the old
 * session (its last checkpoint or its last page), and never before it began.
 */
export function leftoverStayEnds(
  rows: unknown[][],
  lastAlive: number,
): [string, number][] {
  return rows.map((r) => [idOf(r[0]), Math.max(Number(r[1]), lastAlive) + 1]);
}

/** Every visit made in [from, to): one row per visit. */
export function visitTimesQuery(from: number, to: number): JournalQuery {
  return {
    q: `[:find ?v ?at :in $ ?from ?to
 :where [?v :visit/at ?at] [(>= ?at ?from)] [(< ?at ?to)]]`,
    inputs: [["scalar", from], ["scalar", to]],
    columns: [["entity"], ["attr", "visit/at"]],
  };
}

/** An entity cell: `["hosi/ref", id]`, or the id itself. */
export function idOf(cell: unknown): string {
  return Array.isArray(cell) ? String(cell[1]) : String(cell);
}

const WS_PREFIX = "ws:";

/** Builds the snapshot from the answers of `snapshotQueries`, in that order. */
export function assembleSnapshot(
  at: number,
  answers: unknown[][][],
): JournalSnapshot {
  const [
    visits = [],
    windows = [],
    spaces = [],
    ctrs = [],
    pins = [],
    named = [],
  ] = answers;

  const containerOfVisit = new Map<string, number>();
  for (const r of ctrs) containerOfVisit.set(idOf(r[0]), Number(r[1]));
  const windowOf = new Map<string, string>();
  for (const r of windows) windowOf.set(idOf(r[0]), String(r[1]));
  const workspaceOf = new Map<string, string>();
  for (const r of spaces) {
    const ws = idOf(r[1]);
    if (ws.startsWith(WS_PREFIX)) {
      workspaceOf.set(idOf(r[0]), ws.slice(WS_PREFIX.length));
    }
  }
  const pinned = new Set(pins.map((r) => idOf(r[0])));

  type Row = { index: number; visit: string; entry: JournalHistoryEntry };
  const byTab = new Map<string, Row[]>();
  for (const r of visits) {
    const tab = idOf(r[0]);
    const row: Row = {
      index: Number(r[1]),
      visit: idOf(r[2]),
      entry: { url: String(r[3]), title: String(r[4]), at: Number(r[5]) },
    };
    const rows = byTab.get(tab);
    if (rows) rows.push(row);
    else byTab.set(tab, [row]);
  }

  const tabs: JournalSnapshotTab[] = [];
  for (const [tabKey, rows] of byTab) {
    rows.sort((a, b) => a.entry.at - b.entry.at);
    const history: JournalHistoryEntry[] = [];
    for (const { entry } of rows) {
      // A reload or a same-page title change is not a new page.
      if (history.at(-1)?.url === entry.url) {
        history[history.length - 1] = entry;
      } else history.push(entry);
    }
    const last = rows[rows.length - 1];
    tabs.push({
      tabKey,
      workspaceId: workspaceOf.get(tabKey) ?? null,
      windowKey: windowOf.get(tabKey) ?? "",
      index: last.index,
      pinned: pinned.has(tabKey),
      userContextId: containerOfVisit.get(last.visit) ?? 0,
      history: history.slice(-MAX_HISTORY_ENTRIES),
    });
  }
  tabs.sort((a, b) =>
    a.windowKey < b.windowKey
      ? -1
      : a.windowKey > b.windowKey
      ? 1
      : a.index - b.index
  );

  const workspaces: JournalSnapshotWorkspace[] = [];
  for (const r of named) {
    const id = idOf(r[0]);
    if (!id.startsWith(WS_PREFIX)) continue;
    workspaces.push({
      workspaceId: id.slice(WS_PREFIX.length),
      name: String(r[1]),
      icon: String(r[2] ?? ""),
      userContextId: Number(r[3] ?? 0),
    });
  }
  return { at, tabs, workspaces };
}
