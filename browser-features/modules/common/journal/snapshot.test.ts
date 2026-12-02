// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import {
  assert,
  assertEquals,
  runTests,
  type TestCase,
} from "../../../chrome/test/utils/test_harness.ts";
import {
  assembleSnapshot,
  leftoverStayEnds,
  snapshotQueries,
} from "./snapshot.ts";

const json = (v: unknown): string => JSON.stringify(v);
const ref = (id: string) => ["hosi/ref", id];
const WS = "0b9c4a4e-5f1a-4c55-9d6e-2a7c0f6c1e11";

function answers(): unknown[][][] {
  return [
    // visits: tab, index, visit, url, title, at
    [
      [ref("tab:a"), 1, ref("visit:1"), "https://a/1", "A1", 10],
      [ref("tab:a"), 1, ref("visit:2"), "https://a/2", "A2", 20],
      [ref("tab:a"), 1, ref("visit:3"), "https://a/2", "A2 again", 25],
      [ref("tab:b"), 0, ref("visit:4"), "https://b/1", "B1", 15],
    ],
    [[ref("tab:a"), "win-1"], [ref("tab:b"), "win-1"]],
    [[ref("tab:a"), ref(`ws:${WS}`)]],
    [[ref("visit:3"), 2]],
    [[ref("tab:b")]],
    [[ref(`ws:${WS}`), "仕事", "briefcase", 2]],
  ];
}

function testTabsInOrderWithHistory(): void {
  const s = assembleSnapshot(30, answers());
  assertEquals(
    json(s.tabs.map((t) => t.tabKey)),
    json(["tab:b", "tab:a"]),
    "tabs by window, then index",
  );
  const a = s.tabs[1];
  assertEquals(
    json(a.history.map((h) => h.title)),
    json(["A1", "A2 again"]),
    "a reload is not a new page; the newest title wins",
  );
  assertEquals(a.workspaceId, WS, "the workspace, without its key prefix");
  assertEquals(a.userContextId, 2, "the container of the page shown");
}

function testPinnedAndNoWorkspace(): void {
  const s = assembleSnapshot(30, answers());
  const b = s.tabs[0];
  assert(b.pinned, "tab:b is pinned");
  assertEquals(b.workspaceId, null, "a tab in no workspace");
  assertEquals(b.userContextId, 0, "no container");
}

function testWorkspaces(): void {
  const s = assembleSnapshot(30, answers());
  assertEquals(
    json(s.workspaces),
    json([{
      workspaceId: WS,
      name: "仕事",
      icon: "briefcase",
      userContextId: 2,
    }]),
    "named workspaces",
  );
}

function testQueriesTakeTheTime(): void {
  const qs = snapshotQueries(1234);
  assertEquals(qs.length, 6, "six queries in one request");
  assert(
    qs.slice(0, 5).every((q) => json(q.inputs) === json([["scalar", 1234]])),
    "each tab query is at the given time",
  );
  assert(
    qs.every((q) => q.columns.length > 0),
    "every query says how to read its columns",
  );
}

function testLeftoverStaysEnd(): void {
  assertEquals(
    json(leftoverStayEnds([[ref("stay:a"), 100], [ref("stay:b"), 900]], 500)),
    json([["stay:a", 501], ["stay:b", 901]]),
    "after the last sign of life, and never before the stay began",
  );
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "tabs in order, with their pages", fn: testTabsInOrderWithHistory },
    { name: "pinned, and no workspace", fn: testPinnedAndNoWorkspace },
    { name: "named workspaces", fn: testWorkspaces },
    { name: "the queries take the time", fn: testQueriesTakeTheTime },
    { name: "stays left by a killed session end", fn: testLeftoverStaysEnd },
  ];
  await runTests("journal/snapshot.test.ts", tests);
}
