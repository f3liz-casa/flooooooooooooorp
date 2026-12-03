import React from "react";
import { useTranslation } from "react-i18next";
import { Clock, History, Plus, Replace } from "lucide-react";
import { ConfirmModal } from "@/components/common/ConfirmModal.tsx";
import {
  journalApi,
  type JournalMoment,
  type JournalPreview,
  type JournalRestoreResult,
  type PreviewTab,
} from "../dataManager.ts";
import { cleanTitle, hostOf, useFormat } from "../format.ts";
import { Favicon, WorkspaceChip } from "./Visual.tsx";
import { Button } from "@/components/common/button.tsx";
import { Section } from "./Section.tsx";
import styles from "../journal.module.css";

const toLocalInput = (t: number): string => {
  const d = new Date(t - new Date(t).getTimezoneOffset() * 60 * 1000);
  return d.toISOString().slice(0, 16);
};

export function Moment({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const [open, setOpen] = React.useState(false);
  const [at, setAt] = React.useState(() => Date.now());
  const [moments, setMoments] = React.useState<JournalMoment[]>([]);
  const [preview, setPreview] = React.useState<JournalPreview | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);
  const [result, setResult] = React.useState<JournalRestoreResult | null>(
    null,
  );

  React.useEffect(() => {
    if (!enabled || !open) return;
    journalApi.moments(8).then(setMoments).catch(() => {});
  }, [enabled, open]);

  React.useEffect(() => {
    if (!enabled || !open) return;
    let live = true;
    const timer = setTimeout(() => {
      journalApi.stateAt(at).then((p) => live && setPreview(p)).catch(() =>
        live && setPreview(null)
      );
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [at, enabled, open]);

  const groups = React.useMemo(() => {
    const byWs = new Map<string | null, PreviewTab[]>();
    for (const tab of preview?.tabs ?? []) {
      byWs.set(tab.workspaceId, [...(byWs.get(tab.workspaceId) ?? []), tab]);
    }
    return [...byWs].map(([id, tabs]) => ({
      id,
      ws: preview?.workspaces.find((w) => w.workspaceId === id) ?? null,
      tabs,
    }));
  }, [preview]);

  const [nowCount, setNowCount] = React.useState<number | null>(null);
  /** Before asking, count what is open now: the dialog says it in numbers. */
  const askToReplace = () => {
    setNowCount(null);
    setConfirm(true);
    journalApi.stateAt(Date.now()).then((p) => setNowCount(p.tabs.length))
      .catch(() => setNowCount(null));
  };

  const run = async (how: "replace" | "add") => {
    setBusy(true);
    setResult(null);
    try {
      setResult(await journalApi.restoreMoment(at, how));
    } catch (e) {
      setResult({ success: false, error: String(e) });
    } finally {
      setBusy(false);
    }
  };

  const message = (r: JournalRestoreResult): string =>
    r.success
      ? t("journal.restored", {
        count: r.restoredCount ??
          Math.max(0, (r.tabCount ?? 0) - (r.skippedCount ?? 0)),
      })
      : t(`journal.errors.${r.error ?? "unknown"}`, {
        defaultValue: t("journal.errors.unknown", { code: r.error ?? "" }),
      });

  return (
    <Section
      id="moment"
      title={t("journal.momentTitle")}
      lead={t("journal.momentLead")}
    >
      <details
        className={styles.disclosure}
        onToggle={(e) => setOpen(e.currentTarget.open)}
      >
        <summary>
          <History size={16} aria-hidden="true" />
          {open ? t("journal.momentClose") : t("journal.momentOpen")}
        </summary>

        {!enabled && <p className={styles.muted}>{t("journal.turnOnFirst")}</p>}
        {enabled && (
          <div className={styles.momentBody}>
            <div className={styles.momentPick}>
              <label className={styles.fieldLabel} htmlFor="journal-at">
                {t("journal.when")}
              </label>
              <input
                id="journal-at"
                className={styles.dateInput}
                type="datetime-local"
                value={toLocalInput(at)}
                max={toLocalInput(Date.now())}
                onChange={(e) => {
                  const v = new Date(e.currentTarget.value).getTime();
                  if (Number.isFinite(v)) setAt(Math.min(v, Date.now()));
                }}
              />
              {moments.length > 0 && (
                <div className={styles.momentChips}>
                  <span className={styles.muted}>{t("journal.moments")}</span>
                  {moments.map((m) => (
                    <button
                      type="button"
                      key={m.at}
                      className={styles.chip}
                      aria-pressed={Math.abs(m.at - at) < 60 * 1000}
                      onClick={() => setAt(m.at)}
                    >
                      <Clock size={13} aria-hidden="true" />
                      {fmt.full(m.at)}
                      <span className={styles.chipCount}>
                        {t("journal.tabs", { count: m.tabCount })}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className={styles.momentPreview}>
              <p className={styles.momentPreviewHead}>
                {t("journal.openAt", {
                  time: fmt.full(at),
                  count: preview?.tabs.length ?? 0,
                })}
              </p>
              {groups.map((g) => (
                <div key={g.id ?? "none"} className={styles.momentGroup}>
                  <WorkspaceChip
                    name={g.ws?.name || t("journal.noWorkspace")}
                    icon={g.ws?.icon}
                    count={t("journal.tabs", { count: g.tabs.length })}
                    note={g.ws && !g.ws.exists
                      ? t("journal.goneNow")
                      : undefined}
                  />
                  <ul className={styles.tabMini}>
                    {g.tabs.slice(0, 12).map((tab, i) => (
                      <li key={`${tab.url}-${i}`} title={tab.title}>
                        <Favicon url={tab.url} size={16} />
                        <span>
                          {cleanTitle(tab.title, tab.url) || hostOf(tab.url)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <div className={styles.actions}>
              <Button
                variant="primary"
                disabled={busy || !preview?.tabs.length}
                onClick={() => run("add")}
              >
                <Plus size={16} aria-hidden="true" />
                {busy ? t("journal.restoring") : t("journal.addMissing")}
              </Button>
              <Button
                variant="secondary"
                disabled={busy || !preview?.tabs.length}
                onClick={askToReplace}
              >
                <Replace size={16} aria-hidden="true" />
                {t("journal.replace")}
              </Button>
            </div>
            <div role="status" aria-live="polite">
              {result?.success && (
                <p className={styles.doneBox}>{message(result)}</p>
              )}
            </div>
            {result && !result.success && (
              <p className={styles.errorBox} role="alert">{message(result)}</p>
            )}
          </div>
        )}
      </details>
      {confirm && (
        <ConfirmModal
          isOpen
          onClose={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false);
            void run("replace");
          }}
          title={t("journal.replaceConfirmTitle", { time: fmt.full(at) })}
          confirmText={nowCount === null
            ? t("journal.replace")
            : t("journal.replaceConfirmButton", { count: nowCount })}
          cancelText={t("journal.cancel")}
          confirmVariant="danger"
        >
          {/* What will happen, in numbers, where the decision is made. */}
          <dl className={styles.consequences}>
            <div data-tone="loss">
              <dt>{t("journal.replaceCloses")}</dt>
              <dd>
                {nowCount === null
                  ? t("journal.replaceClosesUnknown")
                  : t("journal.replaceClosesCount", { count: nowCount })}
              </dd>
            </div>
            <div>
              <dt>{t("journal.replaceOpens")}</dt>
              <dd>
                {t("journal.replaceOpensCount", {
                  time: fmt.full(at),
                  count: preview?.tabs.length ?? 0,
                })}
              </dd>
            </div>
            <div>
              <dt>{t("journal.replaceUndo")}</dt>
              <dd>{t("journal.replaceUndoHow")}</dd>
            </div>
          </dl>
          <p className={styles.muted}>{t("journal.replaceAlternative")}</p>
        </ConfirmModal>
      )}
    </Section>
  );
}
