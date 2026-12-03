import { useTranslation } from "react-i18next";
import { Switch } from "@/components/common/switch.tsx";
import { Section } from "./Section.tsx";
import { JournalDecision, journalHint } from "./JournalDecision.tsx";
import styles from "../journal.module.css";

/**
 * Whether the journal records.
 *
 * When the page opens with the journal off, this is the one place on it to
 * read closely: it comes first, in the only framed panel, with the facts
 * before the switch. When the page opens with it on, it is an ordinary
 * settings row at the bottom, and stays one whatever the switch does.
 */
export function RecordSettings(
  { enabled, running, careful, retentionDays, onChange }: {
    enabled: boolean | null;
    running: boolean;
    careful: boolean;
    retentionDays: number;
    onChange: (value: boolean) => void;
  },
) {
  const { t } = useTranslation();

  if (careful) {
    return (
      <Section
        id="record"
        title={t("journal.recordTitle")}
        lead={t("journal.recordIntro")}
      >
        <JournalDecision
          id="record"
          enabled={enabled}
          running={running}
          retentionDays={retentionDays}
          onChange={onChange}
        />
      </Section>
    );
  }

  const hint = journalHint(t, enabled ?? false, running);
  return (
    <Section id="record" title={t("journal.recordTitle")}>
      <div className={styles.settingRow}>
        <div>
          <p className={styles.settingLabel}>
            <span id="record-switch-label">{t("journal.enabled")}</span>
            <span className={styles.badge}>{t("journal.beta")}</span>
          </p>
          <p className={styles.muted}>{t("journal.recordDescription")}</p>
          <p className={styles.muted}>{t("journal.historyNote")}</p>
          {hint && <p className={styles.note}>{hint}</p>}
        </div>
        <Switch
          aria-labelledby="record-switch-label"
          checked={enabled ?? false}
          disabled={enabled === null}
          onChange={(e) => onChange(e.currentTarget.checked)}
        />
      </div>
    </Section>
  );
}
