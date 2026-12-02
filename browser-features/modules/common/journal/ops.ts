// SPDX-License-Identifier: MPL-2.0

/**
 * Pure helpers of the browser journal: entity keys, the hosigraph schema, how
 * a chrome event becomes write batches, how a history-clearing request becomes
 * erasures, and the startup watchdog's decision. No Firefox APIs here, so the
 * logic can be tested on its own.
 *
 * DRAFT: see docs in the design doc "hosigraph for Floorp: 技術設計（草案）".
 */

import { siteKindKeyword, siteKindOf } from "./site-kinds.ts";
import type {
  CheckpointReason,
  JournalErasure,
  JournalId,
  JournalOp,
  JournalQuery,
  JournalResponse,
  TabJournalEvent,
  WatchdogVerdict,
} from "./types.ts";

export const PRIMARY_KEY_ATTR = "j/id";

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

export const journalKey = {
  workspace: (workspaceId: string): JournalId => `ws:${workspaceId}`,
  tab: (uuid: string): JournalId => `tab:${uuid}`,
  stay: (uuid: string): JournalId => `stay:${uuid}`,
  visit: (uuid: string): JournalId => `visit:${uuid}`,
  site: (baseDomain: string): JournalId => `site:${baseDomain.toLowerCase()}`,
  container: (userContextId: number): JournalId => `ctr:${userContextId}`,
  checkpoint: (uuid: string): JournalId => `ckpt:${uuid}`,
  wordsMeta: "meta:words" as JournalId,
};

// ---------------------------------------------------------------------------
// Schema (EDN, given to `hosigraph stdio` as the OPEN argument)
// ---------------------------------------------------------------------------

type AttrSchema = {
  type: "string" | "long" | "boolean" | "keyword" | "ref";
  card?: "many";
  unique?: "identity";
  tuple?: string[];
};

/** Attribute → schema. `j/id` is added by `:primary-key`. */
export const JOURNAL_SCHEMA: Record<string, AttrSchema> = {
  "ws/name": { type: "string" },
  "ws/icon": { type: "string" },
  "ws/container": { type: "long" },
  "ws/removed-at": { type: "long" },

  "tab/opened-at": { type: "long" },
  "tab/closed-at": { type: "long" },
  "tab/pinned": { type: "boolean" },
  /** The tab was brought back from the journal: it is no longer "lost". */
  "tab/restored-at": { type: "long" },

  "stay/tab": { type: "ref" },
  "stay/ws": { type: "ref" },
  "stay/window": { type: "string" },
  "stay/index": { type: "long" },
  "stay/from": { type: "long" },
  "stay/until": { type: "long" },
  /** It ended because the tab moved to another window, not closed. */
  "stay/moved": { type: "boolean" },
  /** It ended because the browser quit (written at the next start). */
  "stay/quit": { type: "boolean" },

  "visit/tab": { type: "ref" },
  "visit/url": { type: "string" },
  "visit/title": { type: "string" },
  "visit/site": { type: "ref" },
  "visit/container": { type: "ref" },
  "visit/at": { type: "long" },
  "visit/until": { type: "long" },
  /** The rough kind of the site, by host (site-kinds.ts): `:site.kind/hibi`, … */
  "visit/kind": { type: "keyword" },
  /** The words of the title (Sudachi, see words.ts) and the site's name. */
  "visit/word": { type: "string", card: "many" },

  /** `meta:words`: which tokenizer made the `visit/word`s. */
  "meta/words-mark": { type: "string" },

  "site/host": { type: "string" },
  "ctr/id": { type: "long" },

  "ckpt/at": { type: "long" },
  "ckpt/reason": { type: "keyword" },
  "ckpt/stays": { type: "ref", card: "many" },
  "ckpt/tab-count": { type: "long" },
};

function ednString(s: string): string {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function attrSchemaEdn(s: AttrSchema): string {
  const parts = [`:type :${s.type}`];
  if (s.card) parts.push(`:card :${s.card}`);
  if (s.unique) parts.push(`:unique :${s.unique}`);
  if (s.tuple) parts.push(`:tuple [${s.tuple.map((a) => `:${a}`).join(" ")}]`);
  return `{${parts.join(" ")}}`;
}

/**
 * The OPEN argument of `hosigraph stdio`: `{:dir .. :schema {..} :config {..}}`.
 *
 * The khana is khana-rkt (`:khana [:racket DIR]`): Racket CS is linked into
 * the `hosigraph` executable (built with the cabal flag `khana-racket`), and
 * `DIR` is the bundle made by `khana-rkt/scripts/bundle-racket.sh`. No `dtlv`,
 * no JVM, no other process. `racketDir` must come from Floorp's own install
 * directory, never from a pref a page or a user could set: the bundle is code.
 */
export function buildOpenEdn(options: {
  dir: string;
  racketDir: string;
  coldAfterMs?: number;
}): string {
  const schema = Object.entries(JOURNAL_SCHEMA)
    .map(([attr, s]) => `:${attr} ${attrSchemaEdn(s)}`)
    .join(" ");
  const config = [
    `:primary-key {:attr :${PRIMARY_KEY_ATTR} :type :string}`,
    `:khana [:racket ${ednString(options.racketDir)}]`,
    `:sync true`,
    // Seal by itself so that the tail log stays small between restarts.
    `:seal-events 5000`,
    `:seal-age-ms ${15 * 60 * 1000}`,
  ];
  if (options.coldAfterMs !== undefined) {
    config.push(`:cold-after-ms ${options.coldAfterMs}`);
  }
  return `{:dir ${ednString(options.dir)} :schema {${schema}} :config {${
    config.join(" ")
  }}}`;
}

// ---------------------------------------------------------------------------
// Events → write batches
// ---------------------------------------------------------------------------

/**
 * What one chrome event writes.
 *
 * `ensure` lists entities that the batches refer to and that may not exist
 * yet (a workspace, a site, a container). The caller writes each one it has
 * not seen this session as a batch of its own, ahead of `batches`, inside the
 * same `write-many`: a batch refused with `unique-violation` only means that
 * the entity was already there, and it does not take the others down.
 */
export type EventWrite = {
  ensure: JournalId[];
  batches: JournalOp[][];
};

/** A batch that creates an entity with only its public id. */
export function ensureBatch(id: JournalId): JournalOp[] {
  return [["create", ["tmp", 1], PRIMARY_KEY_ATTR, id]];
}

/** Creates a new entity `id` with the given attributes, in one batch. */
function newEntity(
  id: JournalId,
  attrs: [string, JournalOp[3]][],
): JournalOp[] {
  return [
    ["create", ["tmp", 1], PRIMARY_KEY_ATTR, id],
    ...attrs.map(([a, v]): JournalOp => ["create", ["tmp", 1], a, v]),
  ];
}

/** Sets attributes of an existing entity: a newer Create of a cardinality-one attribute wins. */
function setAttrs(id: JournalId, attrs: [string, JournalOp[3]][]): JournalOp[] {
  return attrs.map(([a, v]): JournalOp => ["create", id, a, v]);
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/** Only pages a person would want back: no about:, chrome:, moz-extension:, data:, blob:. */
export function shouldRecordUrl(url: string): boolean {
  return /^(https?|file):/i.test(url);
}

export function eventToWrite(event: TabJournalEvent): EventWrite {
  switch (event.kind) {
    case "tab-open": {
      const ensure: JournalId[] = [];
      const stayAttrs: [string, JournalOp[3]][] = [
        ["stay/tab", ["ref", event.tabKey]],
        ["stay/window", event.windowKey],
        ["stay/index", event.index],
        ["stay/from", event.at],
      ];
      if (event.workspaceId) {
        const ws = journalKey.workspace(event.workspaceId);
        ensure.push(ws);
        stayAttrs.push(["stay/ws", ["ref", ws]]);
      }
      const batches: JournalOp[][] = [];
      // A resumed tab's entity may be gone (the journal was wiped while
      // SessionStore kept the key): make sure it is there.
      if (event.resumed) ensure.push(event.tabKey);
      if (!event.resumed) {
        batches.push(
          newEntity(event.tabKey, [
            ["tab/opened-at", event.at],
            ["tab/pinned", event.pinned],
          ]),
        );
      }
      batches.push(newEntity(event.stayKey, stayAttrs));
      return { ensure, batches };
    }
    case "tab-close": {
      const batch: JournalOp[] = event.moved
        ? []
        : [["create", event.tabKey, "tab/closed-at", event.at]];
      if (event.stayKey) {
        batch.push(["create", event.stayKey, "stay/until", event.at]);
        if (event.moved) {
          batch.push(["create", event.stayKey, "stay/moved", true]);
        }
      }
      if (event.visitKey && !event.moved) {
        batch.push(["create", event.visitKey, "visit/until", event.at]);
      }
      return { ensure: [], batches: [batch] };
    }
    case "tabs-restored":
      return {
        ensure: [],
        batches: [
          event.tabKeys.map((tab): JournalOp => [
            "create",
            tab,
            "tab/restored-at",
            event.at,
          ]),
        ],
      };
    case "tab-workspace-change": {
      const ws = journalKey.workspace(event.workspaceId);
      const batches: JournalOp[][] = [];
      if (event.oldStayKey) {
        batches.push(setAttrs(event.oldStayKey, [["stay/until", event.at]]));
      }
      batches.push(
        newEntity(event.newStayKey, [
          ["stay/tab", ["ref", event.tabKey]],
          ["stay/ws", ["ref", ws]],
          ["stay/window", event.windowKey],
          ["stay/index", event.index],
          ["stay/from", event.at],
        ]),
      );
      return { ensure: [ws], batches };
    }
    case "tab-move":
      return {
        ensure: [],
        batches: [setAttrs(event.stayKey, [["stay/index", event.index]])],
      };
    case "tab-pinned":
      return {
        ensure: [],
        batches: [setAttrs(event.tabKey, [["tab/pinned", event.pinned]])],
      };
    case "navigate": {
      if (!shouldRecordUrl(event.url)) return { ensure: [], batches: [] };
      const ensure: JournalId[] = [];
      const attrs: [string, JournalOp[3]][] = [
        ["visit/tab", ["ref", event.tabKey]],
        ["visit/url", event.url],
        ["visit/title", event.title],
        ["visit/at", event.at],
        [
          "visit/kind",
          siteKindKeyword(siteKindOf(hostOf(event.url), event.baseDomain)),
        ],
      ];
      if (event.baseDomain) {
        const site = journalKey.site(event.baseDomain);
        ensure.push(site);
        attrs.push(["visit/site", ["ref", site]]);
      }
      if (event.userContextId > 0) {
        const ctr = journalKey.container(event.userContextId);
        ensure.push(ctr);
        attrs.push(["visit/container", ["ref", ctr]]);
      }
      const batches: JournalOp[][] = [];
      if (event.prevVisitKey) {
        batches.push(setAttrs(event.prevVisitKey, [["visit/until", event.at]]));
      }
      batches.push(newEntity(event.visitKey, attrs));
      return { ensure, batches };
    }
    case "title":
      return {
        ensure: [],
        batches: [setAttrs(event.visitKey, [["visit/title", event.title]])],
      };
    case "visit-end":
      return {
        ensure: [],
        batches: [setAttrs(event.visitKey, [["visit/until", event.at]])],
      };
    case "workspace-upsert": {
      const ws = journalKey.workspace(event.workspaceId);
      return {
        ensure: [ws],
        batches: [
          setAttrs(ws, [
            ["ws/name", event.name],
            ["ws/icon", event.icon],
            ["ws/container", event.userContextId],
          ]),
        ],
      };
    }
    case "workspace-remove": {
      const ws = journalKey.workspace(event.workspaceId);
      return {
        ensure: [ws],
        batches: [setAttrs(ws, [["ws/removed-at", event.at]])],
      };
    }
  }
}

/** The extra attributes an `ensure` entity gets, so that it can be found by name. */
export function ensureBatchFor(id: JournalId): JournalOp[] {
  const batch = ensureBatch(id);
  if (id.startsWith("site:")) {
    batch.push(["create", ["tmp", 1], "site/host", id.slice("site:".length)]);
  } else if (id.startsWith("ctr:")) {
    const n = Number(id.slice("ctr:".length));
    if (Number.isFinite(n)) batch.push(["create", ["tmp", 1], "ctr/id", n]);
  }
  return batch;
}

export function checkpointBatch(
  key: JournalId,
  at: number,
  reason: CheckpointReason,
  stayKeys: JournalId[],
): JournalOp[] {
  return newEntity(key, [
    ["ckpt/at", at],
    ["ckpt/reason", `:${reason}`],
    ["ckpt/tab-count", stayKeys.length],
    ...stayKeys.map((s): [string, JournalOp[3]] => ["ckpt/stays", ["ref", s]]),
  ]);
}

/**
 * Stays are not closed when Firefox quits (the tabs are not closed, only put
 * away). At the next start, the stays of the last checkpoint are ended at the
 * checkpoint's time, so that a time-machine read never sees them twice.
 */
export function closeStaysBatch(
  stayKeys: JournalId[],
  at: number,
): JournalOp[] {
  // One millisecond after the checkpoint: the stays were still open at it, so
  // "what was open at the checkpoint" (the restore) finds them.
  return stayKeys.flatMap((s): JournalOp[] => [
    ["create", s, "stay/until", at + 1],
    ["create", s, "stay/quit", true],
  ]);
}

// ---------------------------------------------------------------------------
// History clearing → erasures
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Clear recent history" with a range. Firefox gives microseconds; hosigraph takes ms. */
export function erasuresForRange(
  fromMicros: number,
  toMicros: number,
): JournalErasure[] {
  const from = Math.floor(fromMicros / 1000);
  // `between` is [from, to); +1 so that the last millisecond is included.
  const to = Math.floor(toMicros / 1000) + 1;
  return [["between", Math.max(0, from), to]];
}

/**
 * "Forget about this site": two calls, in order. The site must still exist
 * while `owned-by` looks for what it owns; once erased it names nothing.
 */
export function erasuresForBaseDomain(baseDomain: string): JournalErasure[][] {
  const site = journalKey.site(baseDomain);
  return [[["owned-by", ["visit/site"], [site]]], [["ids", [site]]]];
}

/** A container was removed: every visit made in it. */
export function erasuresForContainer(
  userContextId: number,
): JournalErasure[][] {
  const ctr = journalKey.container(userContextId);
  return [[["owned-by", ["visit/container"], [ctr]]], [["ids", [ctr]]]];
}

/** Retention: everything created before `now - days`. */
export function erasuresForRetention(
  now: number,
  days: number,
): JournalErasure[] {
  return [["between", 0, Math.max(0, now - days * DAY_MS)]];
}

// ---------------------------------------------------------------------------
// Startup watchdog
// ---------------------------------------------------------------------------

export const WATCHDOG_MIN_TABS = 10;
export const WATCHDOG_RATIO = 0.5;

/**
 * Offer to restore when the last checkpoint had at least `minTabs` tabs and
 * fewer than `ratio` of them came back. Tabs the user closed were closed in
 * the journal too, so they are not in the checkpoint.
 */
export function watchdogVerdict(
  expected: number,
  restored: number,
  minTabs = WATCHDOG_MIN_TABS,
  ratio = WATCHDOG_RATIO,
): WatchdogVerdict {
  if (expected >= minTabs && restored < expected * ratio) {
    return { kind: "offer-restore", expected, restored };
  }
  return { kind: "ok" };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/**
 * Every tab that was in a workspace at time ?t, with each of its visits made
 * at or before ?t. The newest visit per tab is picked by `latestVisitPerTab`.
 * DRAFT: not yet run through the door; the entity input shape is a guess.
 */
export function workspaceAtQuery(
  workspaceKey: JournalId,
  at: number,
): JournalQuery {
  return stayAtQuery(at, workspaceKey);
}

/** Every tab open at ?t in any workspace (and in none): what the watchdog restores. */
export function sessionAtQuery(at: number): JournalQuery {
  return stayAtQuery(at, null);
}

/** "Not ended yet": a stay with no `stay/until` reads as ending at the far future. */
const OPEN_END = Number.MAX_SAFE_INTEGER;

function stayAtQuery(at: number, workspaceKey: JournalId | null): JournalQuery {
  const ws = workspaceKey !== null;
  return {
    q: `[:find ?tab ?idx ?url ?title ?vat
 :in $ ${ws ? "?ws " : ""}?t
 :where ${ws ? "[?s :stay/ws ?ws] " : ""}[?s :stay/from ?f] [(<= ?f ?t)]
        [(get-else $ ?s :stay/until ${OPEN_END}) ?u] [(> ?u ?t)]
        [?s :stay/tab ?tab] [?s :stay/index ?idx]
        [?v :visit/tab ?tab] [?v :visit/at ?vat] [(<= ?vat ?t)]
        [?v :visit/url ?url]
        [(get-else $ ?v :visit/title "") ?title]]`,
    inputs: ws
      ? [["scalar", ["hosi/ref", workspaceKey]], ["scalar", at]]
      : [["scalar", at]],
    columns: [
      ["entity"],
      ["attr", "stay/index"],
      ["attr", "visit/url"],
      ["attr", "visit/title"],
      ["attr", "visit/at"],
    ],
  };
}

export type WorkspaceAtRow = {
  tabKey: string;
  index: number;
  url: string;
  title: string;
  at: number;
};

/** One row per tab: its newest visit. Sorted by tab index. */
export function latestVisitPerTab(rows: WorkspaceAtRow[]): WorkspaceAtRow[] {
  const byTab = new Map<string, WorkspaceAtRow>();
  for (const row of rows) {
    const seen = byTab.get(row.tabKey);
    if (!seen || row.at > seen.at) byTab.set(row.tabKey, row);
  }
  return [...byTab.values()].sort((a, b) => a.index - b.index);
}

// ---------------------------------------------------------------------------
// Line codec
// ---------------------------------------------------------------------------

/** Parses one answer line. Throws on a line that is not the contract. */
export function parseResponseLine(line: string): JournalResponse {
  const parsed: unknown = JSON.parse(line);
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error(`not an answer: ${line.slice(0, 200)}`);
  }
  const record = parsed as Record<string, unknown>;
  if ("ok" in record) return { ok: record.ok };
  if (typeof record.error === "string") {
    return {
      error: record.error,
      message: typeof record.message === "string" ? record.message : "",
    };
  }
  throw new Error(`not an answer: ${line.slice(0, 200)}`);
}

/** Splits a stdout chunk into complete lines; returns the rest for the next chunk. */
export function splitLines(
  buffer: string,
  chunk: string,
): { lines: string[]; rest: string } {
  const text = buffer + chunk;
  const parts = text.split(/\r?\n/);
  const rest = parts.pop() ?? "";
  return { lines: parts.filter((l) => l.trim() !== ""), rest };
}
