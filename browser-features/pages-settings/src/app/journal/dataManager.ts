import { rpc } from "../../lib/rpc/rpc.ts";

export const JOURNAL_ENABLED_PREF = "floorp.journal.enabled";
export const JOURNAL_RETENTION_PREF = "floorp.journal.retentionDays";
const DEFAULT_RETENTION_DAYS = 30;

export type JournalMoment = {
  at: number;
  reason: "shutdown" | "periodic";
  tabCount: number;
};

export type JournalStatus = {
  /** Recording now (on, and started with this run of Floorp). */
  enabled: boolean;
  lastCheckpoint: JournalMoment | null;
  /** Something is kept on disk that "delete the records" would remove. */
  hasRecords: boolean;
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

export type LossKind = "workspace-removed" | "closed-together" | "not-reopened";

export type LossWorkspace = {
  workspaceId: string;
  name: string;
  icon: string;
  /** It exists now (by id or by name): the tabs go back into it. */
  exists: boolean;
  /** It was removed in this very loss. */
  removed: boolean;
  tabCount: number;
};

export type LossTab = {
  tabKey: string;
  workspaceId: string | null;
  url: string;
  title: string;
  pages: number;
};

export type JournalLoss = {
  id: string;
  kind: LossKind;
  start: number;
  end: number;
  workspaces: LossWorkspace[];
  tabs: LossTab[];
};

export type JournalVisitHit = {
  visitKey: string;
  url: string;
  title: string;
  at: number;
};

export type JournalTopic = {
  label: string[];
  /** The words that find this topic again next time. */
  signature: string[];
  /** The name the person gave it, or null. */
  name: string | null;
  pages: JournalVisitHit[];
  kinds: Record<string, number>;
};

export type JournalRestoreResult = {
  success: boolean;
  error?: string;
  skippedCount?: number;
  restoredCount?: number;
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
  /** Deletes every record, and the names given to topics. */
  wipe: () => call<boolean>("wipe"),
  losses: (days = 7) => call<JournalLoss[]>("losses", { days }),
  moments: (limit = 40) => call<JournalMoment[]>("moments", { limit }),
  stateAt: (at: number) => call<JournalPreview>("stateAt", { at }),
  search: (text: string, from: number, to: number) =>
    call<JournalVisitHit[]>("search", { text, from, to }),
  topics: (from: number, to: number) =>
    call<JournalTopic[]>("topics", { from, to }),
  /** Names a topic now and in later groupings; "" goes back to its words. */
  nameTopic: (signature: string[], name: string) =>
    call<boolean>("nameTopic", { words: signature, name }),
  /** Brings the tabs of a loss back where they were. */
  restoreLoss: (loss: JournalLoss, tabKeys?: string[]) =>
    call<JournalRestoreResult>("restore", {
      at: loss.start - 1,
      how: "add",
      tabKeys: tabKeys ?? loss.tabs.map((t) => t.tabKey),
    }),
  restoreMoment: (at: number, how: "replace" | "add", workspaceId?: string) =>
    call<JournalRestoreResult>("restore", { at, how, workspaceId }),
  openPages: (name: string, pages: { url: string; title: string }[]) =>
    call<JournalRestoreResult>("openPages", { name, pages }),
  showWorkspace: (name: string) => call<boolean>("showWorkspace", { name }),
};

export async function getJournalEnabled(): Promise<boolean> {
  try {
    return (await rpc.getBoolPref(JOURNAL_ENABLED_PREF)) ?? false;
  } catch {
    return false;
  }
}

/**
 * Whether recording was ever chosen: null until the switch is first set.
 * This relies on the pref having no default value (HosigraphJournal reads
 * it with a fallback of false); give it a default and this is never null.
 */
export async function getJournalChoice(): Promise<boolean | null> {
  try {
    return await rpc.getBoolPref(JOURNAL_ENABLED_PREF);
  } catch (error) {
    console.error("[Journal] Failed to read the recording choice", error);
    // Unknown is not "never chosen": do not ask again on a read error.
    return false;
  }
}

export async function setJournalEnabled(value: boolean): Promise<void> {
  await rpc.setBoolPref(JOURNAL_ENABLED_PREF, value);
}

/** How many days the journal keeps (HosigraphJournal applies it at startup). */
export async function getJournalRetentionDays(): Promise<number> {
  try {
    const days = await rpc.getIntPref(JOURNAL_RETENTION_PREF);
    return typeof days === "number" && days > 0 ? days : DEFAULT_RETENTION_DAYS;
  } catch {
    return DEFAULT_RETENTION_DAYS;
  }
}
