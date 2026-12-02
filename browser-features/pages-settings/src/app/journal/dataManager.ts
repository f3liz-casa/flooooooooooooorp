import { rpc } from "../../lib/rpc/rpc.ts";

export const JOURNAL_ENABLED_PREF = "floorp.journal.enabled";

export type JournalMoment = {
  at: number;
  reason: "shutdown" | "periodic";
  tabCount: number;
};

export type JournalStatus = {
  enabled: boolean;
  lastCheckpoint: JournalMoment | null;
};

export type PreviewTab = {
  workspaceId: string | null;
  url: string;
  title: string;
  pinned: boolean;
  userContextId: number;
  /** Pages in its back/forward list. */
  pages: number;
};

export type PreviewWorkspace = {
  workspaceId: string;
  name: string;
  icon: string;
  /** False: the workspace was removed since; a replace brings it back. */
  exists: boolean;
};

export type JournalPreview = {
  at: number;
  workspaces: PreviewWorkspace[];
  tabs: PreviewTab[];
};

export type JournalActivity = { from: number; to: number; counts: number[] };

export type JournalVisitHit = {
  visitKey: string;
  url: string;
  title: string;
  at: number;
};

export type JournalTopic = {
  label: string[];
  pages: JournalVisitHit[];
  kinds: Record<string, number>;
};

export type JournalRestoreResult = {
  success: boolean;
  error?: string;
  skippedCount?: number;
  tabCount?: number;
};

type Answer<T> = { ok: true; data: T } | { ok: false; error: string };

type JournalBridgeWindow = Window & {
  NRJournal?: (op: string, args?: unknown) => Promise<Answer<unknown>>;
};

async function call<T>(op: string, args?: unknown): Promise<T> {
  const bridge = (window as JournalBridgeWindow).NRJournal;
  if (typeof bridge !== "function") throw new Error("bridge-unavailable");
  const answer = await bridge(op, args ?? null) as Answer<T>;
  if (!answer?.ok) {
    throw new Error(answer && "error" in answer ? answer.error : "unknown");
  }
  return answer.data;
}

export const journalApi = {
  status: () => call<JournalStatus>("status"),
  moments: (limit = 40) => call<JournalMoment[]>("moments", { limit }),
  stateAt: (at: number) => call<JournalPreview>("stateAt", { at }),
  activity: (from: number, to: number, buckets: number) =>
    call<JournalActivity>("activity", { from, to, buckets }),
  search: (text: string) => call<JournalVisitHit[]>("search", { text }),
  topics: (from: number, to: number) =>
    call<JournalTopic[]>("topics", { from, to }),
  restoreAt: (at: number, how: "replace" | "add", workspaceId?: string) =>
    call<JournalRestoreResult>("restoreAt", { at, how, workspaceId }),
};

export async function getJournalEnabled(): Promise<boolean> {
  try {
    return (await rpc.getBoolPref(JOURNAL_ENABLED_PREF)) ?? false;
  } catch {
    return false;
  }
}

export async function setJournalEnabled(value: boolean): Promise<void> {
  await rpc.setBoolPref(JOURNAL_ENABLED_PREF, value);
}
