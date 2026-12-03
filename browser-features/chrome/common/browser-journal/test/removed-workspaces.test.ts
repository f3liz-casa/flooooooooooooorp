// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import {
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";
import type {
  JournalLossView,
  JournalSnapshotTab,
} from "#modules/common/journal/types.ts";
import { parseLiveWorkspaces } from "../backup-file.ts";
import { removedWorkspaces } from "../removed-workspaces.ts";

const WEEKEND = "0b9c4a4e-5f1a-4c55-9d6e-2a7c0f6c1e11";
const HOME = "7d2f1c3b-9a8e-4b6d-8c5f-1e2d3c4b5a69";

const tab = (key: string, workspaceId: string): JournalSnapshotTab => ({
  tabKey: key,
  workspaceId,
  windowKey: "win-1",
  index: 0,
  pinned: false,
  userContextId: 0,
  history: [{ url: `https://${key}/`, title: key, at: 10 }],
});

const removal = (
  id: string,
  name: string,
  end: number,
  tabs: JournalSnapshotTab[],
): JournalLossView => ({
  kind: "workspace-removed",
  start: end - 100,
  end,
  tabs,
  workspaces: [{ workspaceId: id, name, icon: "fox", userContextId: 0 }],
  removedWorkspaceIds: [id],
});

const live = (names: [string, string][]) =>
  parseLiveWorkspaces(JSON.stringify({
    data: names.map(([id, name]) => [id, { name }]),
  }));

function testOneRowPerDeletedWorkspace(): void {
  const rows = removedWorkspaces(
    [
      removal(WEEKEND, "週末", 5000, [
        tab("a", WEEKEND),
        tab("b", WEEKEND),
        // Closed in the same moment, in another workspace: not its tab.
        tab("c", HOME),
      ]),
    ],
    live([[HOME, "家"]]),
    new Set(),
  );
  assertEquals(rows.length, 1, "one row");
  assertEquals(rows[0].name, "週末", "its name");
  assertEquals(rows[0].tabKeys.join(), "a,b", "only its own tabs");
  assertEquals(rows[0].at, 4899, "read just before it was deleted");
  assertEquals(rows[0].removedAt, 5000, "when it was deleted");
}

function testLeavesOutWhatIsBackOrArchived(): void {
  const losses = [removal(WEEKEND, "週末", 5000, [tab("a", WEEKEND)])];
  assertEquals(
    removedWorkspaces(losses, live([["new-id", "週末"]]), new Set()).length,
    0,
    "open again under its name",
  );
  assertEquals(
    removedWorkspaces(losses, live([[WEEKEND, "x"]]), new Set()).length,
    0,
    "open with its id",
  );
  assertEquals(
    removedWorkspaces(losses, live([]), new Set([WEEKEND])).length,
    0,
    "archived",
  );
}

function testNewestDeletionOnly(): void {
  const rows = removedWorkspaces(
    [
      removal(WEEKEND, "週末", 9000, [tab("new", WEEKEND)]),
      removal(WEEKEND, "週末", 5000, [tab("old", WEEKEND)]),
    ],
    live([]),
    new Set(),
  );
  assertEquals(rows.map((r) => r.tabKeys[0]).join(), "new", "the newest only");
}

function testOtherLossesAndEmptyWorkspaces(): void {
  const closed: JournalLossView = {
    ...removal(WEEKEND, "週末", 5000, [tab("a", WEEKEND)]),
    kind: "closed-together",
    removedWorkspaceIds: [],
  };
  const empty = removal(WEEKEND, "週末", 5000, [tab("a", HOME)]);
  assertEquals(
    removedWorkspaces([closed, empty], live([]), new Set()).length,
    0,
    "no deleted workspace with tabs",
  );
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    {
      name: "one row per deleted workspace",
      fn: testOneRowPerDeletedWorkspace,
    },
    {
      name: "leaves out what is back or archived",
      fn: testLeavesOutWhatIsBackOrArchived,
    },
    { name: "newest deletion only", fn: testNewestDeletionOnly },
    {
      name: "other losses and empty workspaces",
      fn: testOtherLossesAndEmptyWorkspaces,
    },
  ];
  await runTests("browser-journal/removed-workspaces.test.ts", tests);
}
