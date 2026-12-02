// SPDX-License-Identifier: MPL-2.0

/**
 * "What did I lose just now?": tabs that are no longer open, were not brought
 * back, and went away together. The restore page lists these as incidents,
 * the way a person remembers them ("I deleted the 週末 workspace", "eight
 * tabs closed at once", "the tabs did not come back after a restart"),
 * instead of making them pick a time.
 *
 * Pure: the queries, and how their rows become incidents.
 */

import { idOf } from "./snapshot.ts";
import type { JournalQuery } from "./types.ts";

export type LossKind = "workspace-removed" | "closed-together" | "not-reopened";

export type JournalLoss = {
  kind: LossKind;
  /** When the first of its tabs went away. A snapshot at `start - 1` has them all. */
  start: number;
  /** When the last of them went away. */
  end: number;
  tabKeys: string[];
  /** Workspaces removed in the same moment (Floorp workspace ids). */
  removedWorkspaceIds: string[];
};

/** Tabs closed this close together belong to one incident. */
export const LOSS_GAP_MS = 4000;
/** Fewer tabs closed together than this is ordinary closing, not a loss. */
export const LOSS_MIN_TABS = 3;

const WS_PREFIX = "ws:";

/** 0 ended stays, 1 tabs open now, 2 tabs restored, 3 removed workspaces. */
export function lossQueries(since: number): JournalQuery[] {
  return [
    {
      q: `[:find ?tab ?s ?u ?q :in $ ?since
 :where [?s :stay/tab ?tab] [?s :stay/until ?u] [(>= ?u ?since)]
        [(get-else $ ?s :stay/moved false) ?m] [(= ?m false)]
        [(get-else $ ?s :stay/quit false) ?q]]`,
      inputs: [["scalar", since]],
      columns: [
        ["entity"],
        ["entity"],
        ["attr", "stay/until"],
        ["attr", "stay/quit"],
      ],
    },
    {
      q: `[:find ?tab :where [?s :stay/tab ?tab]
        [(get-else $ ?s :stay/until -1) ?u] [(= ?u -1)]]`,
      columns: [["entity"]],
    },
    {
      q: `[:find ?tab :where [?tab :tab/restored-at _]]`,
      columns: [["entity"]],
    },
    {
      q: `[:find ?w ?at :in $ ?since
 :where [?w :ws/removed-at ?at] [(>= ?at ?since)]]`,
      inputs: [["scalar", since]],
      columns: [["entity"], ["attr", "ws/removed-at"]],
    },
  ];
}

/**
 * Groups the lost tabs into incidents, newest first. `sessionRestore`: the
 * browser reopens the last session at start; when it does not, tabs that
 * were open at quit were not lost, they were let go.
 */
export function assembleLosses(
  answers: unknown[][][],
  options: {
    sessionRestore: boolean;
    gapMs?: number;
    minTabs?: number;
    max?: number;
  },
): JournalLoss[] {
  const gap = options.gapMs ?? LOSS_GAP_MS;
  const minTabs = options.minTabs ?? LOSS_MIN_TABS;
  const [ended = [], open = [], restored = [], removed = []] = answers;

  const openTabs = new Set(open.map((r) => idOf(r[0])));
  const restoredTabs = new Set(restored.map((r) => idOf(r[0])));
  // Each tab's last stay: when, and whether the browser's quit ended it.
  const last = new Map<string, { until: number; quit: boolean }>();
  for (const r of ended) {
    const tab = idOf(r[0]);
    const until = Number(r[2]);
    const quit = r[3] === true || r[3] === "true";
    const seen = last.get(tab);
    if (!seen || until > seen.until) last.set(tab, { until, quit });
  }
  const lost = [...last]
    .filter(([tab]) => !openTabs.has(tab) && !restoredTabs.has(tab))
    .sort((a, b) => a[1].until - b[1].until);

  const removals = removed
    .map((r) => ({ id: idOf(r[0]), at: Number(r[1]) }))
    .filter((w) => w.id.startsWith(WS_PREFIX));

  type Cluster = { tabs: string[]; start: number; end: number; quit: boolean };
  const clusters: Cluster[] = [];
  for (const [tab, { until, quit }] of lost) {
    const current = clusters.at(-1);
    if (current && until - current.end <= gap) {
      current.tabs.push(tab);
      current.end = until;
      current.quit &&= quit;
    } else {
      clusters.push({ tabs: [tab], start: until, end: until, quit });
    }
  }

  const losses: JournalLoss[] = [];
  for (const c of clusters) {
    const removedWorkspaceIds = removals
      .filter((w) => w.at >= c.start - gap && w.at <= c.end + gap)
      .map((w) => w.id.slice(WS_PREFIX.length));
    let kind: LossKind;
    if (removedWorkspaceIds.length > 0) kind = "workspace-removed";
    else if (c.quit) {
      if (!options.sessionRestore) continue;
      kind = "not-reopened";
    } else if (c.tabs.length >= minTabs) kind = "closed-together";
    else continue;
    losses.push({
      kind,
      start: c.start,
      end: c.end,
      tabKeys: c.tabs,
      removedWorkspaceIds,
    });
  }
  return losses.reverse().slice(0, options.max ?? 12);
}
