// SPDX-License-Identifier: MPL-2.0

/**
 * Types for the browser journal ("ブラウザー日記"): the JSON-lines contract of
 * `hosigraph stdio --json --ids-as-strings` (hosigraph 0.3) and the events the
 * chrome layer hands to the journal.
 *
 * DRAFT: shapes follow hosigraph-abi/src/Hosigraph/Abi/Api.hs and docs/guide.md
 * ("hosigraph stdio", "JSON"). They have not been run against a real binary.
 */

/** A host public id (`:j/id`). Always a string in this journal. */
export type JournalId = string;

/** How an op names an entity: an existing public id, or a placeholder. */
export type JournalRef = JournalId | ["tmp", number];

/** A value in an op. References to other entities are tagged with `ref`. */
export type JournalVal = string | number | boolean | ["ref", JournalRef];

/** `["create", ref, "attr", val]` / `["delete", ref, "attr", val]` */
export type JournalOp =
  | ["create", JournalRef, string, JournalVal]
  | ["delete", JournalRef, string, JournalVal];

export type JournalErasure =
  | ["ids", JournalId[]]
  | ["between", number, number]
  | ["owned-by", string[], JournalId[]]
  | ["owned-by-between", string[], JournalId[], number, number];

export type JournalInput =
  | ["scalar", unknown]
  | ["coll", unknown[]];

export type JournalColumn = ["raw"] | ["entity"] | ["attr", string];

export type JournalQuery = {
  q: string;
  inputs?: JournalInput[];
  columns: JournalColumn[];
};

export type JournalPlace = { val: unknown; id: JournalId };

/** One request line. `args` is omitted for operations that take none. */
export type JournalRequest =
  | { op: "ping" }
  | { op: "write-many"; args: { batches: JournalOp[][] } }
  | { op: "seal" }
  | { op: "get-entities"; args: { ids: JournalId[] } }
  | { op: "query-many"; args: { queries: JournalQuery[] } }
  | {
    op: "highest";
    args: { attr: string; limit: number; after?: JournalPlace };
  }
  | { op: "erase"; args: { erasures: JournalErasure[] } }
  | { op: "clean"; args?: { "max-chunks"?: number } }
  | { op: "freeze"; args?: { "max-units"?: number } }
  | { op: "verify" };

/** One answer line: `{"ok": ...}` or `{"error": "kind", "message": "..."}`. */
export type JournalResponse =
  | { ok: unknown }
  | { error: string; message: string };

/** An entity as `get-entities` answers it: attribute → every value it has now. */
export type JournalEntity = Record<string, unknown[]>;

// ---------------------------------------------------------------------------
// What the chrome layer reports. One event per thing that happened; the
// journal turns each into ops (see ops.ts) and batches them.
// ---------------------------------------------------------------------------

export type TabJournalEvent =
  | {
    kind: "tab-open";
    at: number;
    tabKey: string;
    stayKey: string;
    workspaceId: string | null;
    windowKey: string;
    index: number;
    pinned: boolean;
    /**
     * A tab that SessionStore brought back: its `tab` entity is already in
     * the journal (its key is kept with `SessionStore.setCustomTabValue`), so
     * only a new stay is written.
     */
    resumed: boolean;
  }
  | {
    kind: "tab-close";
    at: number;
    tabKey: string;
    stayKey: string | null;
    visitKey: string | null;
    /** Moved to another window: only its stay here ends. */
    moved?: boolean;
  }
  | {
    kind: "tab-workspace-change";
    at: number;
    tabKey: string;
    oldStayKey: string | null;
    newStayKey: string;
    workspaceId: string;
    windowKey: string;
    index: number;
  }
  | { kind: "tab-move"; at: number; stayKey: string; index: number }
  /** These tabs were brought back from the journal. */
  | { kind: "tabs-restored"; at: number; tabKeys: string[] }
  | { kind: "tab-pinned"; at: number; tabKey: string; pinned: boolean }
  | {
    kind: "navigate";
    at: number;
    tabKey: string;
    prevVisitKey: string | null;
    visitKey: string;
    url: string;
    title: string;
    /** eTLD+1, or "" when it has none (an IP address, a file: URL). */
    baseDomain: string;
    userContextId: number;
  }
  | { kind: "title"; at: number; visitKey: string; title: string }
  /** The tab left a recorded page for one that is not recorded (about:, …). */
  | { kind: "visit-end"; at: number; visitKey: string }
  | {
    kind: "workspace-upsert";
    at: number;
    workspaceId: string;
    name: string;
    icon: string;
    /** The workspace's container (0: none). */
    userContextId: number;
  }
  | { kind: "workspace-remove"; at: number; workspaceId: string };

export type CheckpointReason = "shutdown" | "periodic";

export type Checkpoint = {
  key: string;
  at: number;
  reason: CheckpointReason;
  stayKeys: string[];
  tabCount: number;
};

/** What the startup watchdog decided. */
export type WatchdogVerdict =
  | { kind: "ok" }
  | { kind: "offer-restore"; expected: number; restored: number };

export type JournalTab = {
  tabKey: string;
  url: string;
  title: string;
  index: number;
};

/** The ESM journal's API, as the chrome layer sees it. */
export interface BrowserJournalService {
  readonly enabled: boolean;
  /**
   * Recording now: on, and started with this run of Floorp. Turning the
   * pref on starts recording only at the next start (windows hook their
   * tabs when they open); turning it off stops it at once.
   */
  readonly recording: boolean;
  /** Every window calls it; the first call starts the journal. */
  init(): Promise<void>;
  /** True for exactly one caller per session: that window runs the startup check. */
  claimStartupCheck(): boolean;
  record(event: TabJournalEvent): void;
  /** Tab count of the last checkpoint, read once at startup. */
  lastCheckpoint(): Promise<Checkpoint | null>;
  /** Tabs (url, title, index) that were in `workspaceId` at time `at`. */
  workspaceAt(workspaceId: string, at: number): Promise<JournalTab[]>;
  /** Tabs open at time `at`, in every workspace. */
  tabsAt(at: number): Promise<JournalTab[]>;
  /** Every tab open at `at`, with its workspace, container and pages. */
  stateAt(at: number): Promise<JournalSnapshot>;
  /** Tabs lost together in the last `days` days, newest first. */
  losses(days?: number): Promise<JournalLossView[]>;
  /** The newest checkpoints, newest first. */
  moments(limit: number): Promise<JournalMoment[]>;
  /** Visit times in [from, to): for the time machine's activity strip. */
  visitTimes(from: number, to: number): Promise<number[]>;
  /**
   * Pages whose title has every word of `text` (Japanese by Sudachi), newest
   * first, one per URL. Empty when Sudachi is not installed.
   */
  searchVisits(
    text: string,
    options?: { prefixLast?: boolean; limit?: number },
  ): Promise<JournalVisitHit[]>;
  /**
   * The pages visited in [from, to) (in one workspace, when given), grouped
   * by topic. Pages in no group of three or more are left out.
   */
  topics(options: {
    from: number;
    to: number;
    workspaceId?: string;
    maxPages?: number;
  }): Promise<JournalTopic[]>;
  /**
   * Names the topic whose signature is `words`, for this and every later
   * grouping (topic-names.ts). An empty name goes back to the words.
   */
  nameTopic(words: string[], name: string): void;
  /**
   * Whether anything is kept on disk: the journal's directory exists.
   * True as soon as it has started once, even before the first write.
   */
  hasRecords(): Promise<boolean>;
  /**
   * Everything recorded goes, with the names given to topics. Recording,
   * if on, goes on from empty.
   */
  wipe(): Promise<void>;
}

/** One page of a tab's back/forward list, oldest first. */
export type JournalHistoryEntry = { url: string; title: string; at: number };

/** A tab as it was at a point in time (snapshot.ts). */
export type JournalSnapshotTab = {
  tabKey: string;
  /** Floorp workspace id, or null when the tab was in none. */
  workspaceId: string | null;
  windowKey: string;
  index: number;
  pinned: boolean;
  userContextId: number;
  /** Its pages up to that time, oldest first; the last is the one shown. */
  history: JournalHistoryEntry[];
};

export type JournalSnapshotWorkspace = {
  workspaceId: string;
  name: string;
  icon: string;
  userContextId: number;
};

/** Everything open at one point in time, as the journal remembers it. */
export type JournalSnapshot = {
  at: number;
  tabs: JournalSnapshotTab[];
  /** Workspaces the journal knows by name (any time, not only at `at`). */
  workspaces: JournalSnapshotWorkspace[];
};

/** Tabs lost together (losses.ts), with what they were just before. */
export type JournalLossView = {
  kind: "workspace-removed" | "closed-together" | "not-reopened";
  start: number;
  end: number;
  /** The lost tabs as they were at `start - 1`, with their pages. */
  tabs: JournalSnapshotTab[];
  /** The workspaces those tabs were in, by the journal's names. */
  workspaces: JournalSnapshotWorkspace[];
  removedWorkspaceIds: string[];
};

/** A checkpoint as the time machine lists it. */
export type JournalMoment = {
  at: number;
  reason: CheckpointReason;
  tabCount: number;
};

/** One topic of the pages visited in a span of time (topics.ts). */
export type JournalTopic = {
  /** Its most typical words, best first: a name for it (normal forms). */
  label: string[];
  /** The words most of its pages share: what finds it again (topic-names.ts). */
  signature: string[];
  /** The name the person gave it, or null: then it is named from `label`. */
  name: string | null;
  /** Its pages, most typical first, one per URL. */
  pages: JournalVisitHit[];
  /** How many of its pages are of each site kind (`:site.kind/…` → count). */
  kinds: Record<string, number>;
};

export type JournalVisitHit = {
  visitKey: string;
  url: string;
  title: string;
  at: number;
};
