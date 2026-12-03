// SPDX-License-Identifier: MPL-2.0

/**
 * HosigraphJournal — the browser journal ("ブラウザー日記"), DRAFT.
 *
 * The one place that talks to hosigraph. It starts `hosigraph stdio --json
 * --ids-as-strings @open.edn` as a child process (hosigraph 0.3, built with
 * the cabal flag `khana-racket`; the khana is khana-rkt inside that process),
 * batches what the chrome layer records, and writes it every few seconds with
 * one `write-many`.
 *
 * The journal is a spare record beside SessionStore. It never touches
 * SessionStore's files, and when anything here fails the browser goes on as
 * if the journal did not exist.
 *
 * Not verified against a real binary yet: see the design doc
 * "hosigraph for Floorp: 技術設計（草案）".
 */

import {
  buildOpenEdn,
  checkpointBatch,
  closeStaysBatch,
  ensureBatchFor,
  erasuresForRetention,
  eventToWrite,
  journalKey,
  latestVisitPerTab,
  parseResponseLine,
  sessionAtQuery,
  splitLines,
  workspaceAtQuery,
  type WorkspaceAtRow,
} from "../../common/journal/ops.ts";
import {
  visitWords,
  wordDiff,
  wordSearchQuery,
} from "../../common/journal/words.ts";
import {
  groupByTopic,
  pagesFromRows,
  type TopicPageRow,
  topicPagesQuery,
} from "../../common/journal/topics.ts";
import {
  namesFor,
  parseTopicNames,
  rememberTopicName,
  type TopicName,
  topicSignature,
} from "../../common/journal/topic-names.ts";
import { assembleLosses, lossQueries } from "../../common/journal/losses.ts";
import {
  assembleSnapshot,
  idOf,
  leftoverStayEnds,
  leftoverStaysQuery,
  snapshotQueries,
  visitTimesQuery,
} from "../../common/journal/snapshot.ts";
import { installedSudachi, SudachiWords } from "./SudachiWords.sys.mts";
import type {
  BrowserJournalService,
  Checkpoint,
  CheckpointReason,
  JournalEntity,
  JournalErasure,
  JournalId,
  JournalLossView,
  JournalMoment,
  JournalOp,
  JournalPlace,
  JournalQuery,
  JournalRequest,
  JournalResponse,
  JournalSnapshot,
  JournalTab,
  JournalTopic,
  JournalVisitHit,
  TabJournalEvent,
} from "../../common/journal/types.ts";

// ---------------------------------------------------------------------------
// Firefox APIs (typed by hand: only what is used)
// ---------------------------------------------------------------------------

interface SubprocessPipeIn {
  write(data: string): Promise<number>;
  close(): Promise<void>;
}

interface SubprocessPipeOut {
  readString(): Promise<string>;
}

interface SubprocessProcess {
  stdin: SubprocessPipeIn;
  stdout: SubprocessPipeOut;
  stderr: SubprocessPipeOut;
  wait(): Promise<{ exitCode: number }>;
  kill(timeoutMs?: number): Promise<{ exitCode: number }>;
}

interface SubprocessModule {
  call(options: {
    command: string;
    arguments: string[];
    workdir?: string;
    stdin: "pipe";
    stdout: "pipe";
    stderr: "pipe";
  }): Promise<SubprocessProcess>;
}

const { Subprocess } = ChromeUtils.importESModule(
  "resource://gre/modules/Subprocess.sys.mjs",
) as { Subprocess: SubprocessModule };

const { setTimeout, clearTimeout, setInterval, clearInterval } = ChromeUtils
  .importESModule("resource://gre/modules/Timer.sys.mjs") as {
    setTimeout: (fn: () => void, ms: number) => number;
    clearTimeout: (id: number) => void;
    setInterval: (fn: () => void, ms: number) => number;
    clearInterval: (id: number) => void;
  };

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const PREF_ENABLED = "floorp.journal.enabled";
const PREF_FLUSH_MS = "floorp.journal.flushIntervalMs";
const PREF_RETENTION_DAYS = "floorp.journal.retentionDays";
/** Names people gave to topics (topic-names.ts), as JSON. */
const PREF_TOPIC_NAMES = "floorp.journal.topicNames";

const MAX_OPS_PER_FLUSH = 200;
const CHECKPOINT_INTERVAL_MS = 15 * 60 * 1000;
const RESTART_DELAY_MS = 30 * 1000;
const SHUTDOWN_BUDGET_MS = 3000;
const LOG = "[HosigraphJournal]";
/** Floorp's workspace store (chrome/common/workspaces/utils/workspaces-static-names.ts). */
const WORKSPACE_STORE_PREF = "floorp.workspaces.v4.store";

function getIntPref(name: string, fallback: number): number {
  try {
    return Services.prefs.getIntPref(name, fallback);
  } catch {
    return fallback;
  }
}

/** Installed beside the app: `<GreD>/hosigraph/hosigraph[.exe]` and `<GreD>/hosigraph/racket/`. */
function installedPaths(): { exe: string; racketDir: string } | null {
  try {
    const base = Services.dirsvc.get("GreD", Ci.nsIFile);
    base.append("hosigraph");
    const exe = base.clone();
    exe.append(Services.appinfo.OS === "WINNT" ? "hosigraph.exe" : "hosigraph");
    const racket = base.clone();
    racket.append("racket");
    if (!exe.exists() || !racket.exists()) return null;
    return { exe: exe.path, racketDir: racket.path };
  } catch (e) {
    console.error(LOG, "cannot find the hosigraph install", e);
    return null;
  }
}

function journalDir(): string {
  const dir = Services.dirsvc.get("ProfD", Ci.nsIFile);
  dir.append("floorp-journal");
  return dir.path;
}

// ---------------------------------------------------------------------------
// The child process: one request line in, one answer line out, in order.
// ---------------------------------------------------------------------------

type Pending = {
  resolve: (r: JournalResponse) => void;
  reject: (e: Error) => void;
};

class HosigraphProcess {
  #proc: SubprocessProcess;
  #pending: Pending[] = [];
  #closed = false;
  readonly exited: Promise<number>;

  private constructor(proc: SubprocessProcess) {
    this.#proc = proc;
    void this.#readLoop();
    void this.#drainStderr();
    this.exited = proc.wait().then(({ exitCode }) => {
      this.#closed = true;
      const err = new Error(`hosigraph exited with ${exitCode}`);
      for (const p of this.#pending.splice(0)) p.reject(err);
      return exitCode;
    });
  }

  static async start(exe: string, openFile: string): Promise<HosigraphProcess> {
    const proc = await Subprocess.call({
      command: exe,
      arguments: ["stdio", "--json", "--ids-as-strings", `@${openFile}`],
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    return new HosigraphProcess(proc);
  }

  /** Answers come in the order of the requests, so a FIFO is enough. */
  request(req: JournalRequest): Promise<JournalResponse> {
    if (this.#closed) return Promise.reject(new Error("hosigraph is closed"));
    return new Promise((resolve, reject) => {
      this.#pending.push({ resolve, reject });
      this.#proc.stdin.write(`${JSON.stringify(req)}\n`).catch((e: unknown) => {
        reject(e instanceof Error ? e : new Error(String(e)));
      });
    });
  }

  /** End of input closes the database and exits 0. */
  async close(): Promise<void> {
    if (this.#closed) return;
    try {
      await this.#proc.stdin.close();
    } catch (e) {
      console.error(LOG, "closing stdin", e);
    }
  }

  kill(): void {
    void this.#proc.kill(1000);
  }

  async #readLoop(): Promise<void> {
    let rest = "";
    for (;;) {
      const chunk = await this.#proc.stdout.readString();
      if (!chunk) return; // EOF
      const split = splitLines(rest, chunk);
      rest = split.rest;
      for (const line of split.lines) {
        const waiter = this.#pending.shift();
        if (!waiter) {
          console.error(LOG, "an answer nobody asked for", line.slice(0, 200));
          continue;
        }
        try {
          waiter.resolve(parseResponseLine(line));
        } catch (e) {
          waiter.reject(e instanceof Error ? e : new Error(String(e)));
        }
      }
    }
  }

  async #drainStderr(): Promise<void> {
    for (;;) {
      const text = await this.#proc.stderr.readString();
      if (!text) return;
      console.warn(LOG, "hosigraph:", text.trimEnd());
    }
  }
}

function okOrThrow(r: JournalResponse, what: string): unknown {
  if ("error" in r) throw new Error(`${what}: ${r.error}: ${r.message}`);
  return r.ok;
}

// ---------------------------------------------------------------------------
// The journal
// ---------------------------------------------------------------------------

class Journal implements BrowserJournalService {
  #proc: HosigraphProcess | null = null;
  #starting: Promise<HosigraphProcess | null> | null = null;
  #restarts = 0;
  #stopped = false;

  /** Ops waiting for the next flush, as `write-many` batches. */
  #queue: { ops: JournalOp[]; ensure: boolean }[] = [];
  #queuedOps = 0;
  #flushTimer: number | null = null;
  #checkpointTimer: number | null = null;

  /** Entities known to exist in this session (written, or refused as duplicates). */
  #known = new Set<JournalId>();
  /** tabKey → the stay that is open now. For checkpoints. */
  #openStays = new Map<string, JournalId>();

  #lastCheckpoint: Promise<Checkpoint | null> | null = null;
  #initialized = false;
  #shuttingDown = false;

  /** Null when Sudachi is not installed: then no words, and no search. */
  #sudachi: SudachiWords | null = null;
  /** The open visits: their site and the words written for them. */
  #visitWords = new Map<JournalId, { domain: string; words: string[] }>();

  get enabled(): boolean {
    return !this.#stopped &&
      Services.prefs.getBoolPref(PREF_ENABLED, false) &&
      Services.prefs.getBoolPref("places.history.enabled", true);
  }

  get recording(): boolean {
    return this.#initialized && this.enabled;
  }

  // -- writing ------------------------------------------------------------

  record(event: TabJournalEvent): void {
    if (!this.enabled) return;
    this.#track(event);
    const { ensure, batches } = eventToWrite(event);
    for (const id of ensure) {
      if (this.#known.has(id)) continue;
      this.#known.add(id);
      this.#push(ensureBatchFor(id), true);
    }
    for (const batch of batches) this.#push(batch);
    this.#indexWords(event);
  }

  // -- words ------------------------------------------------------------------

  /** Titles become words off the write path: a failure costs the words only. */
  #indexWords(event: TabJournalEvent): void {
    if (!this.#sudachi) return;
    let visitKey: JournalId;
    let title: string;
    let domain: string;
    switch (event.kind) {
      case "navigate":
        if (event.prevVisitKey) this.#visitWords.delete(event.prevVisitKey);
        visitKey = event.visitKey;
        title = event.title;
        domain = event.baseDomain;
        this.#visitWords.set(visitKey, { domain, words: [] });
        break;
      case "title": {
        const seen = this.#visitWords.get(event.visitKey);
        if (!seen) return;
        visitKey = event.visitKey;
        title = event.title;
        domain = seen.domain;
        break;
      }
      case "tab-close":
        if (event.visitKey) this.#visitWords.delete(event.visitKey);
        return;
      case "visit-end":
        this.#visitWords.delete(event.visitKey);
        return;
      default:
        return;
    }
    const sudachi = this.#sudachi;
    void sudachi.words([title]).then(([titleWords]) => {
      const seen = this.#visitWords.get(visitKey);
      const before = seen?.words ?? [];
      const after = visitWords(titleWords ?? [], domain);
      const { added, removed } = wordDiff(before, after);
      const ops: JournalOp[] = [
        ...removed.map((w): JournalOp => ["delete", visitKey, "visit/word", w]),
        ...added.map((w): JournalOp => ["create", visitKey, "visit/word", w]),
      ];
      if (seen) seen.words = after;
      this.#push(ops);
    }).catch((e: unknown) => {
      console.error(LOG, "words", e);
    });
  }

  async searchVisits(
    text: string,
    options: { prefixLast?: boolean; limit?: number } = {},
  ): Promise<JournalVisitHit[]> {
    if (!this.#sudachi) return [];
    const [words] = await this.#sudachi.words([text]);
    const built = wordSearchQuery(words ?? [], {
      prefixLast: options.prefixLast ?? true,
      limit: (options.limit ?? 20) * 3, // room for the same URL visited again
    });
    if (!built) return [];
    const proc = await this.#process();
    if (!proc) return [];
    await this.flush();
    const answer = okOrThrow(
      await proc.request({
        op: "query-many",
        args: {
          queries: [{
            q: built.q,
            inputs: built.inputs,
            columns: [
              ["entity"],
              ["attr", "visit/url"],
              ["attr", "visit/title"],
              ["attr", "visit/at"],
            ],
          }],
        },
      }),
      "query-many",
    ) as unknown[][][];
    const byUrl = new Map<string, JournalVisitHit>();
    for (const r of answer[0] ?? []) {
      const url = String(r[1]);
      if (byUrl.has(url)) continue; // newest first: keep the first
      byUrl.set(url, {
        visitKey: idOf(r[0]),
        url,
        title: String(r[2]),
        at: Number(r[3]),
      });
    }
    return [...byUrl.values()].slice(0, options.limit ?? 20);
  }

  /**
   * Pages of a span of time grouped by topic. The grouping runs here, on the
   * parent's main thread: about 130 ms for 575 pages (measured in Deno), so
   * `maxPages` keeps it bounded. TODO: move it to a ChromeWorker.
   */
  async topics(options: {
    from: number;
    to: number;
    workspaceId?: string;
    maxPages?: number;
  }): Promise<JournalTopic[]> {
    const proc = await this.#process();
    if (!proc) return [];
    await this.flush();
    const built = topicPagesQuery(
      options.from,
      options.to,
      options.workspaceId ? journalKey.workspace(options.workspaceId) : null,
    );
    const answer = okOrThrow(
      await proc.request({
        op: "query-many",
        args: {
          queries: [{
            q: built.q,
            inputs: built.inputs,
            columns: [
              ["entity"],
              ["attr", "visit/url"],
              ["attr", "visit/title"],
              ["attr", "visit/at"],
              ["attr", "visit/word"],
              ["attr", "visit/kind"],
            ],
          }],
        },
      }),
      "query-many",
    ) as unknown[][][];
    const rows: TopicPageRow[] = (answer[0] ?? []).map((r) => ({
      visitKey: idOf(r[0]),
      url: String(r[1]),
      title: String(r[2]),
      at: Number(r[3]),
      word: String(r[4]),
      kind: String(r[5]),
    }));
    const pages = pagesFromRows(rows, options.maxPages ?? 1000);
    const groups = groupByTopic(
      pages.map((p) => ({ id: p.visitKey, words: p.words })),
    );
    const signatures = groups.map((g) =>
      topicSignature(g.members.map((i) => pages[i].words))
    );
    const names = namesFor(signatures, this.#topicNames());
    return groups.map((g, t) => {
      const kinds: Record<string, number> = {};
      for (const i of g.members) {
        kinds[pages[i].kind] = (kinds[pages[i].kind] ?? 0) + 1;
      }
      return {
        label: g.label,
        signature: signatures[t],
        name: names[t],
        pages: g.members.map((i) => ({
          visitKey: pages[i].visitKey,
          url: pages[i].url,
          title: pages[i].title,
          at: pages[i].at,
        })),
        kinds,
      };
    });
  }

  #topicNames(): TopicName[] {
    try {
      return parseTopicNames(
        Services.prefs.getStringPref(PREF_TOPIC_NAMES, "[]"),
      );
    } catch (e) {
      console.error(LOG, "reading topic names", e);
      return [];
    }
  }

  nameTopic(words: string[], name: string): void {
    const next = rememberTopicName(this.#topicNames(), words, name, Date.now());
    Services.prefs.setStringPref(PREF_TOPIC_NAMES, JSON.stringify(next));
  }

  /**
   * Keeps `meta:words` saying which tokenizer made the words. When it says
   * another one, the words of old visits were made by other rules or another
   * dictionary. TODO: make them again from `visit/title`, a page at a time.
   */
  async #checkWordsMark(): Promise<void> {
    if (!this.#sudachi) return;
    const mark = await this.#sudachi.mark();
    this.#known.add(journalKey.wordsMeta);
    this.#push(ensureBatchFor(journalKey.wordsMeta), true);
    this.#push([["create", journalKey.wordsMeta, "meta/words-mark", mark]]);
  }

  #track(event: TabJournalEvent): void {
    switch (event.kind) {
      case "tab-open":
        this.#openStays.set(event.tabKey, event.stayKey);
        break;
      case "tab-workspace-change":
        this.#openStays.set(event.tabKey, event.newStayKey);
        break;
      case "tab-close":
        // A tab moved to another window opens there before it closes here:
        // forget only the stay that ends, not the one that took its place.
        if (this.#openStays.get(event.tabKey) === event.stayKey) {
          this.#openStays.delete(event.tabKey);
        }
        break;
    }
  }

  #push(batch: JournalOp[], ensure = false): void {
    if (batch.length === 0) return;
    this.#queue.push({ ops: batch, ensure });
    this.#queuedOps += batch.length;
    if (this.#queuedOps >= MAX_OPS_PER_FLUSH) {
      void this.flush();
    } else if (this.#flushTimer === null) {
      this.#flushTimer = setTimeout(
        () => void this.flush(),
        getIntPref(PREF_FLUSH_MS, 3000),
      );
    }
  }

  async flush(): Promise<void> {
    if (this.#flushTimer !== null) {
      clearTimeout(this.#flushTimer);
      this.#flushTimer = null;
    }
    if (this.#queue.length === 0) return;
    const queued = this.#queue.splice(0);
    const batches = queued.map((q) => q.ops);
    this.#queuedOps = 0;
    const proc = await this.#process();
    if (!proc) return;
    try {
      const answers = okOrThrow(
        await proc.request({ op: "write-many", args: { batches } }),
        "write-many",
      );
      if (Array.isArray(answers)) {
        answers.forEach((a: unknown, i: number) => {
          if (!Array.isArray(a) || a[0] !== "error") return;
          // An ensure batch refused as a duplicate means the entity was there.
          if (a[1] === "unique-violation" && queued[i].ensure) return;
          console.error(LOG, "batch refused", a[1], a[2]);
        });
      }
    } catch (e) {
      // The journal is a spare: drop the batch rather than retry and slow the
      // browser. `uncertain-write` must not be resent either (it may replay).
      console.error(LOG, "write-many failed; batch dropped", e);
    }
  }

  // -- checkpoints ----------------------------------------------------------

  async checkpoint(reason: CheckpointReason): Promise<void> {
    if (!this.enabled) return;
    const key = journalKey.checkpoint(
      Services.uuid.generateUUID().toString().slice(1, -1),
    );
    this.#push(
      checkpointBatch(key, Date.now(), reason, [...this.#openStays.values()]),
    );
    await this.flush();
  }

  /** The newest checkpoint written before this session started. Read once. */
  lastCheckpoint(): Promise<Checkpoint | null> {
    this.#lastCheckpoint ??= this.#readLastCheckpoint();
    return this.#lastCheckpoint;
  }

  async #readLastCheckpoint(): Promise<Checkpoint | null> {
    const proc = await this.#process();
    if (!proc) return null;
    try {
      // Point reads (`highest`, `get-entities`) stay on khana-rkt's own
      // thread, so the reader places (about 60 MB each) are not started.
      const places = okOrThrow(
        await proc.request({
          op: "highest",
          args: { attr: "ckpt/at", limit: 1 },
        }),
        "highest",
      ) as JournalPlace[];
      if (places.length === 0) return null;
      const [entity] = okOrThrow(
        await proc.request({
          op: "get-entities",
          args: { ids: [places[0].id] },
        }),
        "get-entities",
      ) as JournalEntity[];
      const at = Number(entity["ckpt/at"]?.[0] ?? 0);
      const stayKeys = (entity["ckpt/stays"] ?? [])
        .map((
          v,
        ) => (Array.isArray(v) && v[0] === "hosi/ref" ? String(v[1]) : null))
        .filter((v): v is string => v !== null);
      const reasonRaw = String(entity["ckpt/reason"]?.[0] ?? ":periodic");
      return {
        key: places[0].id,
        at,
        reason: reasonRaw === ":shutdown" ? "shutdown" : "periodic",
        stayKeys,
        tabCount: Number(entity["ckpt/tab-count"]?.[0] ?? stayKeys.length),
      };
    } catch (e) {
      console.error(LOG, "reading the last checkpoint", e);
      return null;
    }
  }

  // -- reads ----------------------------------------------------------------

  workspaceAt(workspaceId: string, at: number): Promise<JournalTab[]> {
    return this.#tabsBy(
      workspaceAtQuery(journalKey.workspace(workspaceId), at),
    );
  }

  tabsAt(at: number): Promise<JournalTab[]> {
    return this.#tabsBy(sessionAtQuery(at));
  }

  async stateAt(at: number): Promise<JournalSnapshot> {
    const proc = await this.#process();
    if (!proc) return { at, tabs: [], workspaces: [] };
    await this.flush();
    const answers = okOrThrow(
      await proc.request({
        op: "query-many",
        args: { queries: snapshotQueries(at) },
      }),
      "query-many",
    ) as unknown[][][];
    return assembleSnapshot(at, answers);
  }

  async losses(days = 7): Promise<JournalLossView[]> {
    const proc = await this.#process();
    if (!proc) return [];
    await this.flush();
    const since = Date.now() - days * 24 * 60 * 60 * 1000;
    const answers = okOrThrow(
      await proc.request({
        op: "query-many",
        args: { queries: lossQueries(since) },
      }),
      "query-many",
    ) as unknown[][][];
    const found = assembleLosses(answers, {
      // 3: "Open previous windows and tabs".
      sessionRestore: Services.prefs.getIntPref("browser.startup.page", 1) ===
        3,
    });
    const views: JournalLossView[] = [];
    for (const loss of found) {
      const before = await this.stateAt(loss.start - 1);
      const keys = new Set(loss.tabKeys);
      const tabs = before.tabs.filter((t) =>
        keys.has(t.tabKey) && t.history.length > 0
      );
      if (tabs.length === 0) continue;
      const wanted = new Set([
        ...tabs.map((t) => t.workspaceId).filter((w): w is string => !!w),
        ...loss.removedWorkspaceIds,
      ]);
      views.push({
        kind: loss.kind,
        start: loss.start,
        end: loss.end,
        tabs,
        workspaces: before.workspaces.filter((w) => wanted.has(w.workspaceId)),
        removedWorkspaceIds: loss.removedWorkspaceIds,
      });
    }
    return views;
  }

  async moments(limit: number): Promise<JournalMoment[]> {
    const proc = await this.#process();
    if (!proc) return [];
    await this.flush();
    const places = okOrThrow(
      await proc.request({
        op: "highest",
        args: { attr: "ckpt/at", limit: Math.max(1, Math.min(limit, 500)) },
      }),
      "highest",
    ) as JournalPlace[];
    if (places.length === 0) return [];
    const entities = okOrThrow(
      await proc.request({
        op: "get-entities",
        args: { ids: places.map((p) => p.id) },
      }),
      "get-entities",
    ) as JournalEntity[];
    return entities.map((e) => ({
      at: Number(e["ckpt/at"]?.[0] ?? 0),
      reason: String(e["ckpt/reason"]?.[0] ?? "") === ":shutdown"
        ? "shutdown"
        : "periodic",
      tabCount: Number(e["ckpt/tab-count"]?.[0] ?? 0),
    }));
  }

  async visitTimes(from: number, to: number): Promise<number[]> {
    const proc = await this.#process();
    if (!proc) return [];
    await this.flush();
    const answer = okOrThrow(
      await proc.request({
        op: "query-many",
        args: { queries: [visitTimesQuery(from, to)] },
      }),
      "query-many",
    ) as unknown[][][];
    return (answer[0] ?? []).map((r) => Number(r[1])).sort((a, b) => a - b);
  }

  // -- workspaces -------------------------------------------------------------

  /** Workspace id → what was last written for it. */
  #workspaces = new Map<string, string>();

  /**
   * Follows Floorp's workspace store (a pref, so one observer serves every
   * window) and writes each workspace's name, icon and container: a restore
   * can then bring back a workspace that is gone.
   */
  #observeWorkspaces = (): void => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(
        Services.prefs.getStringPref(WORKSPACE_STORE_PREF, "{}"),
      );
    } catch {
      return;
    }
    const data = (parsed as { data?: unknown }).data;
    if (!Array.isArray(data)) return;
    const now = Date.now();
    const seen = new Set<string>();
    for (const item of data) {
      if (!Array.isArray(item) || typeof item[0] !== "string") continue;
      const [id, ws] = item as [string, Record<string, unknown>];
      seen.add(id);
      const name = typeof ws?.name === "string" ? ws.name : "";
      const icon = typeof ws?.icon === "string" ? ws.icon : "";
      const userContextId = Number.isSafeInteger(ws?.userContextId)
        ? Number(ws.userContextId)
        : 0;
      const written = JSON.stringify([name, icon, userContextId]);
      if (this.#workspaces.get(id) === written) continue;
      this.#workspaces.set(id, written);
      this.record({
        kind: "workspace-upsert",
        at: now,
        workspaceId: id,
        name,
        icon,
        userContextId,
      });
    }
    for (const id of [...this.#workspaces.keys()]) {
      if (seen.has(id)) continue;
      this.#workspaces.delete(id);
      this.record({ kind: "workspace-remove", at: now, workspaceId: id });
    }
  };

  #startupCheckClaimed = false;
  claimStartupCheck(): boolean {
    if (this.#startupCheckClaimed) return false;
    this.#startupCheckClaimed = true;
    return true;
  }

  async #tabsBy(query: JournalQuery): Promise<JournalTab[]> {
    const proc = await this.#process();
    if (!proc) return [];
    await this.flush();
    // A query is read by a khana-rkt reader place; the pool starts here, at
    // the first query, and not at open.
    const answer = okOrThrow(
      await proc.request({ op: "query-many", args: { queries: [query] } }),
      "query-many",
    ) as unknown[][][];
    const rows: WorkspaceAtRow[] = (answer[0] ?? []).map((r) => ({
      tabKey: idOf(r[0]),
      index: Number(r[1]),
      url: String(r[2]),
      title: String(r[3]),
      at: Number(r[4]),
    }));
    return latestVisitPerTab(rows).map(({ tabKey, url, title, index }) => ({
      tabKey,
      url,
      title,
      index,
    }));
  }

  // -- erasing (called by JournalSanitizer) ----------------------------------

  /** Each inner list is one `erase` call, in order; then one `clean`. */
  async erase(calls: JournalErasure[][]): Promise<void> {
    const proc = await this.#process();
    if (!proc) return;
    await this.flush();
    for (const erasures of calls) {
      okOrThrow(
        await proc.request({ op: "erase", args: { erasures } }),
        "erase",
      );
    }
    okOrThrow(await proc.request({ op: "clean" }), "clean");
    // Ids erased are free again only after their chunk is dropped; forget
    // what we know so that the next reference ensures it once more.
    this.#known.clear();
  }

  async hasRecords(): Promise<boolean> {
    try {
      return await IOUtils.exists(journalDir());
    } catch (e) {
      console.error(LOG, "looking for the journal directory", e);
      return false;
    }
  }

  /**
   * "Clear all history", or "delete the records" in the journal's settings:
   * stop, remove the directory, start again empty.
   */
  async wipe(): Promise<void> {
    this.#queue = [];
    this.#queuedOps = 0;
    const proc = this.#proc;
    this.#proc = null;
    if (proc) {
      await proc.close();
      await Promise.race([
        proc.exited,
        new Promise((r) => setTimeout(() => r(null), 3000)),
      ]);
      proc.kill();
    }
    try {
      await IOUtils.remove(journalDir(), {
        recursive: true,
        ignoreAbsent: true,
      });
    } catch (e) {
      console.error(LOG, "removing the journal directory", e);
    }
    this.#known.clear();
    this.#lastCheckpoint = null;
    // The words that find a named topic come from page titles: they go too.
    Services.prefs.clearUserPref(PREF_TOPIC_NAMES);
    // Workspace names are not history: write them again for the next restore.
    this.#workspaces.clear();
    this.#observeWorkspaces();
  }

  async applyRetention(): Promise<void> {
    const days = getIntPref(PREF_RETENTION_DAYS, 30);
    await this.erase([erasuresForRetention(Date.now(), days)]);
    const proc = await this.#process();
    if (proc) okOrThrow(await proc.request({ op: "freeze" }), "freeze");
  }

  // -- lifecycle ------------------------------------------------------------

  /** Called by every browser window; only the first call does anything. */
  async init(): Promise<void> {
    if (this.#initialized || !this.enabled) return;
    this.#initialized = true;
    const { AsyncShutdown } = ChromeUtils.importESModule(
      "resource://gre/modules/AsyncShutdown.sys.mjs",
    ) as {
      AsyncShutdown: {
        profileChangeTeardown: {
          addBlocker(name: string, fn: () => Promise<void>): void;
        };
      };
    };
    // Before the profile closes, while the journal's directory is still there.
    AsyncShutdown.profileChangeTeardown.addBlocker(
      "Floorp: write the journal's shutdown checkpoint",
      () => this.shutdown(),
    );
    const sudachi = installedSudachi();
    if (sudachi) {
      this.#sudachi = new SudachiWords(sudachi, "A");
      void this.#checkWordsMark().catch((e: unknown) => {
        console.error(LOG, "words mark", e);
      });
    }
    Services.prefs.addObserver(WORKSPACE_STORE_PREF, this.#observeWorkspaces);
    this.#observeWorkspaces();
    const last = await this.lastCheckpoint();
    if (last) {
      // Stays of the last session were not closed at quit: end them now.
      this.#push(closeStaysBatch(last.stayKeys, last.at));
    }
    await this.#closeLeftoverStays(last?.at ?? 0).catch((e: unknown) => {
      console.error(LOG, "closing the last session's stays", e);
    });
    this.#checkpointTimer = setInterval(
      () => void this.checkpoint("periodic"),
      CHECKPOINT_INTERVAL_MS,
    );
    setTimeout(() =>
      void this.applyRetention().catch((e: unknown) => {
        console.error(LOG, "retention", e);
      }), 10 * 60 * 1000);
  }

  /** When this session began: stays from before it belong to the last one. */
  readonly #sessionStart = Date.now();

  /**
   * A session that was killed (no shutdown checkpoint) leaves the stays it
   * opened after its last checkpoint open, and its tabs would look open
   * forever. End them just after the last thing it wrote.
   */
  async #closeLeftoverStays(lastCheckpointAt: number): Promise<void> {
    const proc = await this.#process();
    if (!proc) return;
    await this.flush();
    const answer = okOrThrow(
      await proc.request({
        op: "query-many",
        args: { queries: [leftoverStaysQuery(this.#sessionStart)] },
      }),
      "query-many",
    ) as unknown[][][];
    const rows = answer[0] ?? [];
    if (rows.length === 0) return;
    // The newest page written before this session: the last sign of life.
    const places = okOrThrow(
      await proc.request({
        op: "highest",
        args: { attr: "visit/at", limit: 200 },
      }),
      "highest",
    ) as JournalPlace[];
    let lastAlive = lastCheckpointAt;
    for (const p of places) {
      const at = Number(p.val);
      if (at < this.#sessionStart) {
        lastAlive = Math.max(lastAlive, at);
        break;
      }
    }
    const ends = leftoverStayEnds(rows, lastAlive);
    for (let i = 0; i < ends.length; i += MAX_OPS_PER_FLUSH / 2) {
      this.#push(
        ends.slice(i, i + MAX_OPS_PER_FLUSH / 2).flatMap((
          [stay, at],
        ): JournalOp[] => [
          ["create", stay, "stay/until", at],
          ["create", stay, "stay/quit", true],
        ]),
      );
    }
    console.info(LOG, `ended ${ends.length} stays left by the last session`);
  }

  async shutdown(): Promise<void> {
    // From here on an exit of hosigraph is expected, not a crash to restart.
    this.#shuttingDown = true;
    Services.prefs.removeObserver(
      WORKSPACE_STORE_PREF,
      this.#observeWorkspaces,
    );
    if (this.#checkpointTimer !== null) clearInterval(this.#checkpointTimer);
    void this.#sudachi?.stop();
    const proc = this.#proc;
    if (!proc) return;
    const work = (async () => {
      await this.checkpoint("shutdown");
      okOrThrow(await proc.request({ op: "seal" }), "seal");
      await proc.close();
      await proc.exited;
    })();
    const budget = new Promise<void>((r) => setTimeout(r, SHUTDOWN_BUDGET_MS));
    try {
      await Promise.race([work, budget]);
    } catch (e) {
      console.error(LOG, "shutdown", e);
    }
    this.#stopped = true;
  }

  #process(): Promise<HosigraphProcess | null> {
    if (this.#proc) return Promise.resolve(this.#proc);
    this.#starting ??= this.#start().finally(() => {
      this.#starting = null;
    });
    return this.#starting;
  }

  async #start(): Promise<HosigraphProcess | null> {
    if (!this.enabled) return null;
    const paths = installedPaths();
    if (!paths) {
      console.warn(LOG, "hosigraph is not installed; the journal is off");
      this.#stopped = true;
      return null;
    }
    try {
      const dir = journalDir();
      await IOUtils.makeDirectory(dir, { ignoreExisting: true });
      const openFile = PathUtils.join(dir, "open.edn");
      await IOUtils.writeUTF8(
        openFile,
        buildOpenEdn({ dir, racketDir: paths.racketDir }),
      );
      const proc = await HosigraphProcess.start(paths.exe, openFile);
      // Opening reads the khana first; `ping` answers once it is open.
      okOrThrow(await proc.request({ op: "ping" }), "ping");
      this.#proc = proc;
      void proc.exited.then((code) => this.#onExit(proc, code));
      return proc;
    } catch (e) {
      // `world-busy` (another Floorp has this profile open) lands here too.
      console.error(LOG, "cannot start hosigraph; the journal is off", e);
      this.#stopped = true;
      return null;
    }
  }

  #onExit(proc: HosigraphProcess, code: number): void {
    if (this.#proc !== proc || this.#stopped || this.#shuttingDown) return;
    this.#proc = null;
    console.error(LOG, `hosigraph exited (${code})`);
    if (this.#restarts >= 1) {
      this.#stopped = true;
      return;
    }
    this.#restarts++;
    setTimeout(() => void this.#process(), RESTART_DELAY_MS);
  }
}

export const HosigraphJournal = new Journal();
