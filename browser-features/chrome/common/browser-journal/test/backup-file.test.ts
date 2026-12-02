// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import {
  assert,
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";
import type { JournalSnapshot } from "#modules/common/journal/types.ts";
import { isWorkspaceBackupFile } from "../../workspaces/utils/workspaces-backup-helpers.ts";
import {
  pagesToBackupFile,
  parseLiveWorkspaces,
  snapshotToBackupFile,
} from "../backup-file.ts";

const json = (v: unknown): string => JSON.stringify(v);
const WORK = "0b9c4a4e-5f1a-4c55-9d6e-2a7c0f6c1e11";
const HOME = "7d2f1c3b-9a8e-4b6d-8c5f-1e2d3c4b5a69";
const NEW = "11111111-2222-4333-8444-555555555555";

const snapshot: JournalSnapshot = {
  at: 1000,
  tabs: [
    {
      tabKey: "tab:a",
      workspaceId: HOME,
      windowKey: "win-1",
      index: 0,
      pinned: true,
      userContextId: 0,
      history: [{ url: "https://a/", title: "A", at: 10 }],
    },
    {
      tabKey: "tab:b",
      workspaceId: WORK,
      windowKey: "win-1",
      index: 1,
      pinned: false,
      userContextId: 2,
      history: [
        { url: "https://b/1", title: "B1", at: 20 },
        { url: "https://b/2", title: "B2", at: 30 },
      ],
    },
  ],
  workspaces: [{ workspaceId: WORK, name: "仕事", icon: "", userContextId: 2 }],
};

const live = parseLiveWorkspaces(json({
  defaultID: HOME,
  order: [HOME, NEW],
  data: [[HOME, { name: "Home", userContextId: 0 }], [NEW, {
    name: "Later",
    userContextId: 0,
  }]],
}));

function testReplaceIsAValidWorkspacesFile(): void {
  const file = snapshotToBackupFile(snapshot, {
    how: "replace",
    live,
    workspacesEnabled: true,
  });
  assert(file !== null, "a file");
  assert(isWorkspaceBackupFile(file), "the backup restore accepts it");
  assertEquals(file!.mode, "workspaces", "workspaces mode");
  assertEquals(
    json(file!.workspaceState!.order),
    json([HOME, NEW, WORK]),
    "today's workspaces first, then the one that is gone",
  );
  assertEquals(
    file!.workspaceState!.workspaces[2].name,
    "仕事",
    "a workspace that is gone comes back by its name from the journal",
  );
  assertEquals(
    file!.workspaceState!.currentWorkspaceId,
    WORK,
    "the workspace of the tab looked at last",
  );
}

function testHistoryAndSelection(): void {
  const file = snapshotToBackupFile(snapshot, {
    how: "replace",
    live,
    workspacesEnabled: true,
  })!;
  const [a, b] = file.windows[0].tabs;
  assert(a.pinned && !a.isSelected, "tab:a pinned, not selected");
  assert(b.isSelected, "the tab looked at last is selected");
  assertEquals(
    json((b.state as { entries: { url: string }[] }).entries.map((e) => e.url)),
    json(["https://b/1", "https://b/2"]),
    "back/forward list from the journal",
  );
  assertEquals(b.userContextId, 2, "its container");
}

function testAddKeepsEachTabsWorkspace(): void {
  const file = snapshotToBackupFile(snapshot, {
    how: "add",
    live,
    workspacesEnabled: true,
    skipTab: (t) => t.tabKey === "tab:a",
  });
  assert(isWorkspaceBackupFile(file), "valid");
  assertEquals(file!.windows[0].tabs.length, 1, "tabs still open are skipped");
  assertEquals(
    file!.windows[0].tabs[0].workspaceId,
    WORK,
    "the tab goes back to its own workspace",
  );
  assertEquals(
    json(file!.workspaceState!.order),
    json([WORK]),
    "only the workspaces the tabs are in: nothing else is touched",
  );
}

function testAddWithoutWorkspacesIsATabsFile(): void {
  const file = snapshotToBackupFile(snapshot, {
    how: "add",
    live,
    workspacesEnabled: false,
  });
  assert(isWorkspaceBackupFile(file), "valid");
  assertEquals(file!.mode, "tabs", "workspaces are off");
}

function testPagesAsANewWorkspace(): void {
  const file = pagesToBackupFile(
    "京都・紅葉",
    [{ url: "https://a/", title: "A" }, { url: "https://b/", title: "B" }],
    true,
    NEW,
  );
  assert(isWorkspaceBackupFile(file), "valid");
  assertEquals(file!.workspaceState!.workspaces[0].name, "京都・紅葉", "named");
  assertEquals(file!.windows[0].tabs.length, 2, "both pages");
}

function testOnlyOneWorkspace(): void {
  const file = snapshotToBackupFile(snapshot, {
    how: "add",
    live,
    workspacesEnabled: true,
    onlyWorkspaceId: WORK,
  });
  assertEquals(file!.windows[0].tabs[0].url, "https://b/2", "only 仕事's tab");
}

function testNothingToRestore(): void {
  const file = snapshotToBackupFile(snapshot, {
    how: "add",
    live,
    workspacesEnabled: true,
    skipTab: () => true,
  });
  assertEquals(file, null, "no file when every tab is still open");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    {
      name: "replace is a valid workspaces file",
      fn: testReplaceIsAValidWorkspacesFile,
    },
    { name: "history and the selected tab", fn: testHistoryAndSelection },
    {
      name: "add keeps each tab's workspace",
      fn: testAddKeepsEachTabsWorkspace,
    },
    {
      name: "add without workspaces is a tabs file",
      fn: testAddWithoutWorkspacesIsATabsFile,
    },
    { name: "pages as a new workspace", fn: testPagesAsANewWorkspace },
    { name: "only one workspace", fn: testOnlyOneWorkspace },
    { name: "nothing to restore", fn: testNothingToRestore },
  ];
  await runTests("browser-journal/backup-file.test.ts", tests);
}
