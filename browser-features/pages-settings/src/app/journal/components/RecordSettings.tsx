import { useTranslation } from "react-i18next";
import { Lock } from "lucide-react";
import { Switch } from "@/components/common/switch.tsx";
import styles from "../journal.module.css";

const FACTS = ["records", "skips", "erase", "where"] as const;

/**
 * Whether the journal records. Before it does, this is the first thing on
 * the page and says plainly what is kept, what is not, and how it goes
 * away, so the choice is made knowing. Once recording, it is a quiet row at
 * the bottom.
 */
export function RecordSettings(
  { enabled, running, prominent, retentionDays, onChange }: {
    enabled: boolean | null;
    running: boolean;
    prominent: boolean;
    retentionDays: number;
    onChange: (value: boolean) => void;
  },
) {
  const { t } = useTranslation();
  return (
    <section
      className={styles.block}
      data-prominent={prominent ? "" : undefined}
      aria-labelledby="record-heading"
    >
      <div
        className={styles.recordRow}
        data-prominent={prominent ? "" : undefined}
      >
        <span
          className={styles.blockIcon}
          data-tone={prominent ? "recall" : "quiet"}
          aria-hidden="true"
        >
          <Lock size={20} />
        </span>
        <div className={styles.recordText}>
          <h2 id="record-heading" className={styles.recordTitle}>
            {t("journal.enabled")}
          </h2>
          <p className={styles.muted}>
            {prominent
              ? t("journal.recordIntro")
              : t("journal.recordDescription")}
          </p>
          {enabled && !running && (
            <p className={styles.note}>{t("journal.restartToStart")}</p>
          )}
          {!enabled && prominent && (
            <p className={styles.muted}>{t("journal.startsNext")}</p>
          )}
        </div>
        <Switch
          aria-labelledby="record-heading"
          aria-describedby={prominent ? "record-facts" : undefined}
          checked={enabled ?? false}
          disabled={enabled === null}
          onChange={(e) => onChange(e.currentTarget.checked)}
        />
      </div>
      {prominent && (
        <dl id="record-facts" className={styles.recordFacts}>
          {FACTS.map((fact) => (
            <div key={fact} className={styles.recordFact}>
              <dt>{t(`journal.facts.${fact}.term`)}</dt>
              <dd>
                {t(`journal.facts.${fact}.desc`, { count: retentionDays })}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
