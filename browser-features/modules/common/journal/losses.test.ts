// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import {
  assert,
  assertEquals,
  runTests,
  type TestCase,
} from "../../../chrome/test/utils/test_harness.ts";
import { assembleLosses } from "./losses.ts";

const json = (v: unknown): string => JSON.stringify(v);
const ref = (id: string) => ["hosi/ref", id];
const WS = "0b9c4a4e-5f1a-4c55-9d6e-2a7c0f6c1e11";

/** Rows of an ended stay: tab, stay, until, quit. */
const stay = (tab: string, until: number, quit = false) => [
  ref(tab),
  ref(`stay:${tab}:${until}`),
  until,
  quit,
];

function testClosedTogether(): void {
  const losses = assembleLosses([
    [stay("tab:a", 1000), stay("tab:b", 1500), stay("tab:c", 2500)],
    [],
    [],
    [],
  ], { sessionRestore: true });
  assertEquals(losses.length, 1, "one incident");
  assertEquals(losses[0].kind, "closed-together", "three tabs at once");
  assertEquals(losses[0].start, 1000, "it starts with the first tab");
  assertEquals(
    json(losses[0].tabKeys),
    json(["tab:a", "tab:b", "tab:c"]),
    "all three",
  );
}

function testOrdinaryClosingIsNotALoss(): void {
  const losses = assembleLosses([
    [stay("tab:a", 1000), stay("tab:b", 60_000)],
    [],
    [],
    [],
  ], { sessionRestore: true });
  assertEquals(losses.length, 0, "tabs closed one by one");
}

function testStillOpenOrRestoredIsNotLost(): void {
  const losses = assembleLosses([
    [stay("tab:a", 1000), stay("tab:b", 1100), stay("tab:c", 1200)],
    [[ref("tab:a")]],
    [[ref("tab:b")]],
    [],
  ], { sessionRestore: true, minTabs: 1 });
  assertEquals(json(losses[0].tabKeys), json(["tab:c"]), "only tab:c is lost");
}

function testWorkspaceRemoved(): void {
  const losses = assembleLosses([
    [stay("tab:a", 1000)],
    [],
    [],
    [[ref(`ws:${WS}`), 1200]],
  ], { sessionRestore: true });
  assertEquals(losses[0].kind, "workspace-removed", "even one tab");
  assertEquals(
    json(losses[0].removedWorkspaceIds),
    json([WS]),
    "the workspace",
  );
}

function testQuitNeedsSessionRestore(): void {
  const rows = [
    [
      stay("tab:a", 1000, true),
      stay("tab:b", 1000, true),
      stay("tab:c", 1000, true),
    ],
    [],
    [],
    [],
  ];
  assertEquals(
    assembleLosses(rows, { sessionRestore: true })[0].kind,
    "not-reopened",
    "the browser should have reopened them",
  );
  assertEquals(
    assembleLosses(rows, { sessionRestore: false }).length,
    0,
    "a browser that starts fresh lets them go",
  );
}

function testNewestFirst(): void {
  const losses = assembleLosses([
    [
      stay("tab:a", 1000),
      stay("tab:b", 1001),
      stay("tab:c", 1002),
      stay("tab:d", 90_000),
      stay("tab:e", 90_001),
      stay("tab:f", 90_002),
    ],
    [],
    [],
    [],
  ], { sessionRestore: true });
  assert(losses.length === 2 && losses[0].start === 90_000, "newest first");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "tabs closed together", fn: testClosedTogether },
    {
      name: "ordinary closing is not a loss",
      fn: testOrdinaryClosingIsNotALoss,
    },
    {
      name: "open or restored is not lost",
      fn: testStillOpenOrRestoredIsNotLost,
    },
    { name: "a removed workspace", fn: testWorkspaceRemoved },
    { name: "quit needs session restore", fn: testQuitNeedsSessionRestore },
    { name: "newest first", fn: testNewestFirst },
  ];
  await runTests("journal/losses.test.ts", tests);
}
