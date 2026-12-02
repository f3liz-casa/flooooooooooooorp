import React from "react";
import { useTranslation } from "react-i18next";
import { Lock } from "lucide-react";
import { DiaryHeader } from "./components/DiaryHeader.tsx";
import { Switch } from "@/components/common/switch.tsx";
import {
  getJournalEnabled,
  journalApi,
  setJournalEnabled,
} from "./dataManager.ts";
import { Losses } from "./components/Losses.tsx";
import { Recall } from "./components/Recall.tsx";
import { Moment } from "./components/Moment.tsx";
import styles from "./journal.module.css";

/**
 * The browser journal, by what people come here for:
 * 1. something is gone and they want it back (Losses: first, one button),
 * 2. they want to find a page they saw (Recall: search and topics),
 * 3. rarely, everything as it was at one moment (Moment: folded away),
 * and last, whether the journal records at all.
 */
export default function Page() {
  const { t, i18n } = useTranslation();
  const [enabled, setEnabled] = React.useState<boolean | null>(null);
  const [running, setRunning] = React.useState(false);
  const [lossCount, setLossCount] = React.useState<number | null>(null);

  React.useEffect(() => {
    void getJournalEnabled().then(setEnabled);
    journalApi.status().then((s) => setRunning(s.enabled)).catch(() =>
      setRunning(false)
    );
  }, []);

  const active = enabled === true && running;

  return (
    <div
      className={`floorp-settings-page ${styles.page}`}
      lang={i18n.language || undefined}
    >
      <DiaryHeader enabled={active} lossCount={lossCount} />

      <Losses enabled={active} onCount={setLossCount} />
      <Recall enabled={active} />
      <Moment enabled={active} />

      <section className={styles.block} aria-labelledby="record-heading">
        <div className={styles.recordRow}>
          <span
            className={styles.blockIcon}
            data-tone="quiet"
            aria-hidden="true"
          >
            <Lock size={20} />
          </span>
          <div className={styles.recordText}>
            <h2 id="record-heading" className={styles.recordTitle}>
              {t("journal.enabled")}
            </h2>
            <p className={styles.muted}>{t("journal.recordDescription")}</p>
            {enabled && !running && (
              <p className={styles.note}>{t("journal.restartToStart")}</p>
            )}
          </div>
          <Switch
            aria-labelledby="record-heading"
            checked={enabled ?? false}
            disabled={enabled === null}
            onChange={(e) => {
              const value = e.currentTarget.checked;
              setEnabled(value);
              void setJournalEnabled(value);
            }}
          />
        </div>
      </section>
    </div>
  );
}
