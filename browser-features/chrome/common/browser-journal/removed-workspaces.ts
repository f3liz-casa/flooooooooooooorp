// SPDX-License-Identifier: MPL-2.0

/**
 * Workspaces deleted lately whose tabs the journal still has: the workspace
 * panel lists them next to the archived ones, so a deleted workspace can be
 * opened again from where it was deleted.
 *
 * Pure: losses in, rows out.
 */

import type { JournalLossView } from "#modules/common/journal/types.ts";
import type { LiveWorkspaces, RemovedWorkspace } from "./types.ts";

/**
 * One row per deleted workspace, newest first. Left out: workspaces open now
 * (by id, or by name: a restore makes them again under their name), the ids
 * in `hidden` (archived: the archive lists them already), and workspaces
 * whose tabs the journal does not have.
 */
export function removedWorkspaces(
  losses: JournalLossView[],
  live: LiveWorkspaces,
  hidden: ReadonlySet<string>,
): RemovedWorkspace[] {
  const liveNames = new Set(
    [...live.workspaces.values()].map((w) => w.name).filter((n) => n !== ""),
  );
  const seen = new Set<string>();
  const rows: RemovedWorkspace[] = [];
  for (const loss of losses) {
    if (loss.kind !== "workspace-removed") continue;
    for (const id of loss.removedWorkspaceIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const ws = loss.workspaces.find((w) => w.workspaceId === id);
      const name = ws?.name ?? "";
      if (live.workspaces.has(id) || liveNames.has(name) || hidden.has(id)) {
        continue;
      }
      const tabKeys = loss.tabs
        .filter((t) => t.workspaceId === id)
        .map((t) => t.tabKey);
      if (tabKeys.length === 0) continue;
      rows.push({
        workspaceId: id,
        name,
        icon: ws?.icon ?? "",
        tabCount: tabKeys.length,
        removedAt: loss.end,
        at: loss.start - 1,
        tabKeys,
      });
    }
  }
  return rows;
}
