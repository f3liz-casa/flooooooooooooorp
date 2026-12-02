// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import {
  assert,
  assertEquals,
  runTests,
  type TestCase,
} from "../../../chrome/test/utils/test_harness.ts";
import {
  buildOpenEdn,
  checkpointBatch,
  closeStaysBatch,
  ensureBatchFor,
  erasuresForBaseDomain,
  erasuresForRange,
  erasuresForRetention,
  eventToWrite,
  journalKey,
  latestVisitPerTab,
  parseResponseLine,
  splitLines,
  watchdogVerdict,
} from "./ops.ts";

const json = (v: unknown): string => JSON.stringify(v);

function testTabOpenCreatesTabAndStay(): void {
  const w = eventToWrite({
    kind: "tab-open",
    at: 1000,
    tabKey: "tab:a",
    stayKey: "stay:a1",
    workspaceId: "w1",
    windowKey: "win-1",
    index: 3,
    pinned: false,
    resumed: false,
  });
  assertEquals(json(w.ensure), json(["ws:w1"]), "the workspace is ensured");
  assertEquals(w.batches.length, 2, "one batch for the tab, one for the stay");
  assertEquals(
    json(w.batches[0][0]),
    json(["create", ["tmp", 1], "j/id", "tab:a"]),
    "a new entity carries its public id in the same batch",
  );
  assert(
    w.batches[1].some((op) =>
      json(op) === json(["create", ["tmp", 1], "stay/ws", ["ref", "ws:w1"]])
    ),
    "the stay points at the workspace",
  );
}

function testResumedTabWritesOnlyAStay(): void {
  const w = eventToWrite({
    kind: "tab-open",
    at: 1,
    tabKey: "tab:a",
    stayKey: "stay:a2",
    workspaceId: null,
    windowKey: "win-1",
    index: 0,
    pinned: false,
    resumed: true,
  });
  assertEquals(w.batches.length, 1, "the tab entity is already there");
  assertEquals(
    json(w.ensure),
    json(["tab:a"]),
    "the tab is ensured: the journal may have been wiped since",
  );
}

function testMovedTabIsNotClosed(): void {
  const w = eventToWrite({
    kind: "tab-close",
    at: 5,
    tabKey: "tab:a",
    stayKey: "stay:a1",
    visitKey: "visit:1",
    moved: true,
  });
  assertEquals(
    json(w.batches),
    json([[
      ["create", "stay:a1", "stay/until", 5],
      ["create", "stay:a1", "stay/moved", true],
    ]]),
    "a tab moved to another window: only its stay here ends",
  );
}

function testNavigateSkipsInternalPages(): void {
  const w = eventToWrite({
    kind: "navigate",
    at: 1,
    tabKey: "tab:a",
    prevVisitKey: null,
    visitKey: "visit:1",
    url: "about:newtab",
    title: "",
    baseDomain: "",
    userContextId: 0,
  });
  assertEquals(w.batches.length, 0, "about: pages are not written");
}

function testNavigateClosesPreviousVisit(): void {
  const w = eventToWrite({
    kind: "navigate",
    at: 2000,
    tabKey: "tab:a",
    prevVisitKey: "visit:1",
    visitKey: "visit:2",
    url: "https://example.com/",
    title: "Example",
    baseDomain: "Example.com",
    userContextId: 2,
  });
  assertEquals(
    json(w.ensure),
    json(["site:example.com", "ctr:2"]),
    "site and container are ensured, the site lower-cased",
  );
  assertEquals(
    json(w.batches[0]),
    json([["create", "visit:1", "visit/until", 2000]]),
    "the previous visit gets its end",
  );
}

function testEnsureBatchForSite(): void {
  assertEquals(
    json(ensureBatchFor("site:example.com")),
    json([
      ["create", ["tmp", 1], "j/id", "site:example.com"],
      ["create", ["tmp", 1], "site/host", "example.com"],
    ]),
    "a site carries its host",
  );
}

function testCheckpointCountsStays(): void {
  const batch = checkpointBatch("ckpt:1", 5, "shutdown", ["stay:a", "stay:b"]);
  assert(
    batch.some((op) =>
      json(op) === json(["create", ["tmp", 1], "ckpt/tab-count", 2])
    ),
    "tab-count is the number of stays",
  );
  assert(
    batch.some((op) =>
      json(op) === json(["create", ["tmp", 1], "ckpt/reason", ":shutdown"])
    ),
    "the reason is a keyword",
  );
}

function testStaysEndAfterTheCheckpoint(): void {
  assertEquals(
    json(closeStaysBatch(["stay:a"], 1000)),
    json([
      ["create", "stay:a", "stay/until", 1001],
      ["create", "stay:a", "stay/quit", true],
    ]),
    "still open at the checkpoint, so the restore finds them",
  );
}

function testRangeIsMilliseconds(): void {
  assertEquals(
    json(erasuresForRange(1_000_000, 2_000_000)),
    json([["between", 1000, 2001]]),
    "microseconds become a half-open millisecond span",
  );
}

function testDomainIsTwoCalls(): void {
  const calls = erasuresForBaseDomain("example.com");
  assertEquals(calls.length, 2, "owned-by first, then the site itself");
  assertEquals(
    json(calls[0]),
    json([["owned-by", ["visit/site"], ["site:example.com"]]]),
    "visits of the site, deleted ones included",
  );
}

function testRetention(): void {
  const day = 24 * 60 * 60 * 1000;
  assertEquals(
    json(erasuresForRetention(40 * day, 30)),
    json([["between", 0, 10 * day]]),
    "everything older than 30 days",
  );
}

function testWatchdog(): void {
  assertEquals(watchdogVerdict(214, 3).kind, "offer-restore", "214 → 3 offers");
  assertEquals(watchdogVerdict(214, 200).kind, "ok", "most came back");
  assertEquals(watchdogVerdict(4, 0).kind, "ok", "too few to judge");
}

function testLatestVisitPerTab(): void {
  const rows = latestVisitPerTab([
    { tabKey: "tab:b", index: 1, url: "https://b/1", title: "", at: 1 },
    { tabKey: "tab:a", index: 0, url: "https://a/1", title: "", at: 1 },
    { tabKey: "tab:b", index: 1, url: "https://b/2", title: "", at: 5 },
  ]);
  assertEquals(
    json(rows.map((r) => r.url)),
    json(["https://a/1", "https://b/2"]),
    "newest visit per tab, in tab order",
  );
}

function testLineCodec(): void {
  const first = splitLines("", '{"ok":1}\r\n{"ok"');
  assertEquals(json(first.lines), json(['{"ok":1}']), "a whole line");
  assertEquals(first.rest, '{"ok"', "the rest waits for more");
  const second = splitLines(first.rest, ":2}\n");
  assertEquals(json(second.lines), json(['{"ok":2}']), "the rest completes");
  const err = parseResponseLine('{"error":"conflict","message":"m"}');
  assert("error" in err && err.error === "conflict", "an error line");
}

function testOpenEdn(): void {
  const edn = buildOpenEdn({
    dir: 'C:\\p "x"',
    racketDir: "/opt/floorp/hosigraph/racket",
  });
  assert(edn.includes(':dir "C:\\\\p \\"x\\""'), "the dir is escaped");
  assert(
    edn.includes(":primary-key {:attr :j/id :type :string}"),
    "primary key",
  );
  assert(
    edn.includes(':khana [:racket "/opt/floorp/hosigraph/racket"]'),
    "khana-rkt from the bundled Racket",
  );
  assert(edn.includes(":ckpt/stays {:type :ref :card :many}"), "many refs");
}

function testKeys(): void {
  assertEquals(journalKey.site("Example.COM"), "site:example.com", "site key");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    {
      name: "tab-open creates a tab and a stay",
      fn: testTabOpenCreatesTabAndStay,
    },
    {
      name: "a resumed tab writes only a stay",
      fn: testResumedTabWritesOnlyAStay,
    },
    { name: "a moved tab is not closed", fn: testMovedTabIsNotClosed },
    {
      name: "internal pages are not written",
      fn: testNavigateSkipsInternalPages,
    },
    {
      name: "navigation ends the previous visit",
      fn: testNavigateClosesPreviousVisit,
    },
    { name: "a site is ensured with its host", fn: testEnsureBatchForSite },
    { name: "a checkpoint counts its stays", fn: testCheckpointCountsStays },
    {
      name: "stays end after the checkpoint",
      fn: testStaysEndAfterTheCheckpoint,
    },
    { name: "a range is erased in milliseconds", fn: testRangeIsMilliseconds },
    { name: "forgetting a site is two calls", fn: testDomainIsTwoCalls },
    { name: "retention erases what is older", fn: testRetention },
    { name: "the watchdog threshold", fn: testWatchdog },
    { name: "newest visit per tab", fn: testLatestVisitPerTab },
    { name: "the line codec", fn: testLineCodec },
    { name: "the OPEN argument", fn: testOpenEdn },
    { name: "keys", fn: testKeys },
  ];
  await runTests("journal/ops.test.ts", tests);
}
