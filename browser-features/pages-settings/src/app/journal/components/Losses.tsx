import React from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  CheckCircle2,
  FolderX,
  Layers,
  LifeBuoy,
  ListChecks,
  RotateCcw,
  ShieldCheck,
  Undo2,
} from "lucide-react";
import {
  journalApi,
  type JournalLoss,
  type JournalRestoreResult,
  type LossKind,
} from "../dataManager.ts";
import { cleanTitle, hostOf, useFormat } from "../format.ts";
import { CozyButton, Favicon, Skeleton, WorkspaceChip } from "./Visual.tsx";
import styles from "../journal.module.css";

const KIND_ICON: Record<LossKind, typeof Layers> = {
  "workspace-removed": FolderX,
  "closed-together": Layers,
  "not-reopened": RotateCcw,
};

function useRestoreMessage() {
  const { t } = useTranslation();
  return (r: JournalRestoreResult): string => {
    if (!r.success) {
      return t(`journal.errors.${r.error ?? "unknown"}`, {
        defaultValue: t("journal.errors.unknown", { code: r.error ?? "" }),
      });
    }
    const count = r.restoredCount ??
      Math.max(0, (r.tabCount ?? 0) - (r.skippedCount ?? 0));
    const done = t("journal.restored", { count });
    return r.skippedCount
      ? `${done} ${t("journal.skipped", { count: r.skippedCount })}`
      : done;
  };
}

function LossCard(
  { loss, featured, index, onDone }: {
    loss: JournalLoss;
    featured: boolean;
    index: number;
    onDone: () => void;
  },
) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const message = useRestoreMessage();
  const [busy, setBusy] = React.useState(false);
  const [picking, setPicking] = React.useState(false);
  const [picked, setPicked] = React.useState<Set<string>>(
    () => new Set(loss.tabs.map((tab) => tab.tabKey)),
  );
  const [result, setResult] = React.useState<JournalRestoreResult | null>(
    null,
  );
  const titleId = `loss-${loss.id}`;
  const Icon = KIND_ICON[loss.kind];
  const removed = loss.workspaces.filter((w) => w.removed);
  const nameOf = (id: string | null) =>
    loss.workspaces.find((w) => w.workspaceId === id)?.name ?? "";

  const headline = loss.kind === "workspace-removed"
    ? t("journal.loss.workspaceRemoved", {
      names: removed.map((w) => `「${w.name || t("journal.unnamed")}」`)
        .join("、"),
      count: loss.tabs.length,
    })
    : loss.kind === "not-reopened"
    ? t("journal.loss.notReopened", { count: loss.tabs.length })
    : t("journal.loss.closedTogether", { count: loss.tabs.length });

  const restore = async (keys?: string[]) => {
    setBusy(true);
    setResult(null);
    try {
      const r = await journalApi.restoreLoss(loss, keys);
      setResult(r);
      if (r.success) onDone();
    } catch (e) {
      setResult({ success: false, error: String(e) });
    } finally {
      setBusy(false);
    }
  };

  const shownTabs = loss.tabs.slice(0, featured ? 5 : 3);
  const done = result?.success === true;
  const targets = loss.workspaces.filter((w) => w.tabCount > 0);

  return (
    <article
      className={styles.lossCard}
      data-kind={loss.kind}
      data-featured={featured ? "" : undefined}
      data-done={done ? "" : undefined}
      aria-labelledby={titleId}
      style={{ "--i": index } as React.CSSProperties}
    >
      {done && (
        <span className={styles.stamp} aria-hidden="true">
          {t("journal.stamp")}
        </span>
      )}
      <span className={styles.lossIcon} aria-hidden="true">
        {done ? <CheckCircle2 size="1.15em" /> : <Icon size="1.15em" />}
      </span>
      <h3 id={titleId} className={styles.lossTitle}>{headline}</h3>
      <div className={styles.lossBody}>
        <p className={styles.meta}>
          <time dateTime={new Date(loss.end).toISOString()}>
            {fmt.relative(loss.end)}
          </time>
          <span aria-hidden="true">·</span>
          {fmt.full(loss.end)}
        </p>

        {targets.length > 0 && (
          <div className={styles.wsRow}>
            <span className={styles.wsRowLabel}>{t("journal.backTo")}</span>
            {targets.map((w) => (
              <WorkspaceChip
                key={w.workspaceId}
                name={w.name || t("journal.unnamed")}
                icon={w.icon}
                count={t("journal.tabs", { count: w.tabCount })}
                note={w.exists || done ? undefined : t("journal.willRecreate")}
              />
            ))}
          </div>
        )}

        {!picking && (
          <ul className={styles.tabPreview}>
            {shownTabs.map((tab) => (
              <li key={tab.tabKey}>
                <Favicon url={tab.url} />
                <span className={styles.tabText}>
                  <span className={styles.tabTitle}>
                    {cleanTitle(tab.title, tab.url)}
                  </span>
                  <span className={styles.tabHost}>{hostOf(tab.url)}</span>
                </span>
                {tab.pages > 1 && (
                  <span
                    className={styles.backBadge}
                    title={t("journal.backHint")}
                  >
                    <Undo2 size={12} aria-hidden="true" />
                    {tab.pages - 1}
                  </span>
                )}
              </li>
            ))}
            {loss.tabs.length > shownTabs.length && (
              <li className={styles.more}>
                {t("journal.andMore", {
                  count: loss.tabs.length - shownTabs.length,
                })}
              </li>
            )}
          </ul>
        )}

        {picking && (
          <fieldset className={styles.pickList}>
            <legend>{t("journal.pickLegend")}</legend>
            <div className={styles.pickTools}>
              <button
                type="button"
                className={styles.linkButton}
                onClick={() =>
                  setPicked(new Set(loss.tabs.map((tab) => tab.tabKey)))}
              >
                {t("journal.pickAll")}
              </button>
              <button
                type="button"
                className={styles.linkButton}
                onClick={() => setPicked(new Set())}
              >
                {t("journal.pickNone")}
              </button>
            </div>
            {loss.tabs.map((tab) => (
              <label key={tab.tabKey} className={styles.pickRow}>
                <input
                  type="checkbox"
                  checked={picked.has(tab.tabKey)}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.currentTarget.checked) {
                      next.add(tab.tabKey);
                    } else next.delete(tab.tabKey);
                    setPicked(next);
                  }}
                />
                <Favicon url={tab.url} />
                <span className={styles.tabText}>
                  <span className={styles.tabTitle}>
                    {cleanTitle(tab.title, tab.url)}
                  </span>
                  <span className={styles.tabHost}>
                    {nameOf(tab.workspaceId) || hostOf(tab.url)}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        )}

        {!done && (
          <div className={styles.actions}>
            {picking
              ? (
                <CozyButton
                  tone="rescue"
                  size={featured ? "lg" : "md"}
                  disabled={busy || picked.size === 0}
                  onClick={() => restore([...picked])}
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  {busy
                    ? t("journal.restoring")
                    : t("journal.restorePicked", { count: picked.size })}
                </CozyButton>
              )
              : (
                <CozyButton
                  tone="rescue"
                  size={featured ? "lg" : "md"}
                  disabled={busy}
                  aria-describedby={titleId}
                  onClick={() => restore()}
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  {busy
                    ? t("journal.restoring")
                    : t("journal.restoreAll", { count: loss.tabs.length })}
                </CozyButton>
              )}
            <CozyButton
              disabled={busy}
              onClick={() => setPicking(!picking)}
            >
              <ListChecks size={16} aria-hidden="true" />
              {picking ? t("journal.pickClose") : t("journal.pick")}
            </CozyButton>
          </div>
        )}

        <div role="status" aria-live="polite">
          {result?.success && (
            <div className={styles.doneBox}>
              <p>{message(result)}</p>
              <div className={styles.doneLinks}>
                {targets.map((w) => (
                  <button
                    type="button"
                    key={w.workspaceId}
                    className={styles.openWs}
                    onClick={() => void journalApi.showWorkspace(w.name)}
                  >
                    {t("journal.showWorkspace", { name: w.name })}
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        {result && !result.success && (
          <p className={styles.errorBox} role="alert">{message(result)}</p>
        )}
      </div>
    </article>
  );
}

export function Losses(
  { enabled, onCount }: {
    enabled: boolean;
    onCount?: (count: number) => void;
  },
) {
  const { t } = useTranslation();
  const [losses, setLosses] = React.useState<JournalLoss[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [restored, setRestored] = React.useState<Set<string>>(new Set());

  React.useEffect(() => {
    if (losses) onCount?.(losses.filter((l) => !restored.has(l.id)).length);
  }, [losses, restored, onCount]);

  const load = React.useCallback(() => {
    journalApi.losses(7).then((l) => {
      setLosses(l);
      setFailed(false);
    }).catch(() => setFailed(true));
  }, []);

  React.useEffect(() => {
    if (!enabled) return;
    load();
    // Something may be lost while the page is open: look again on return.
    const onFocus = () => load();
    globalThis.addEventListener("focus", onFocus);
    return () => globalThis.removeEventListener("focus", onFocus);
  }, [enabled, load]);

  return (
    <section className={styles.block} aria-labelledby="losses-heading">
      <header className={styles.blockHead}>
        <span
          className={styles.blockIcon}
          data-tone="rescue"
          aria-hidden="true"
        >
          <LifeBuoy size={18} />
        </span>
        <h2 id="losses-heading">{t("journal.lossesTitle")}</h2>
        <p className={styles.blockLead}>{t("journal.lossesLead")}</p>
      </header>

      {!enabled && <p className={styles.muted}>{t("journal.turnOnFirst")}</p>}
      {enabled && failed && (
        <p className={styles.errorBox} role="alert">
          {t("journal.loadFailed")}{" "}
          <button type="button" className={styles.linkButton} onClick={load}>
            {t("journal.retry")}
          </button>
        </p>
      )}
      {enabled && !failed && losses === null && <Skeleton rows={2} />}
      {enabled && losses?.length === 0 && (
        <div className={styles.emptyState}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <ShieldCheck size="1.15em" />
          </span>
          <p className={styles.emptyTitle}>{t("journal.noLosses")}</p>
          <p className={`${styles.muted} ${styles.emptyHint}`}>
            {t("journal.noLossesHint")}
          </p>
        </div>
      )}
      {enabled && losses && losses.length > 0 && (
        <div className={styles.lossList}>
          {losses.map((loss, i) => (
            <LossCard
              key={loss.id}
              loss={loss}
              featured={i === 0}
              index={i}
              onDone={() =>
                setRestored((r) => new Set([...r, loss.id]))}
            />
          ))}
        </div>
      )}
    </section>
  );
}
