import { useTranslation } from "react-i18next";
import { Switch } from "@/components/common/switch.tsx";
import { Section } from "./Section.tsx";
import styles from "../journal.module.css";

/**
 * Only what a reader would guess wrong if it were not said. What they would
 * guess right (private windows are not recorded, page contents are not)
 * is left to the section's lead: said once, where skimming is fine, so it
 * does not teach the eye that this panel holds nothing new.
 */
const FACTS = ["searchWords", "keeping", "visible"] as const;

/**
 * Whether the journal records.
 *
 * Before it does, this is the one place on the page to read closely, and it
 * is built for that, not only told so: it is the only framed panel on an
 * otherwise unframed page, it comes first, it holds three short facts, and
 * the switch comes after them, so the eye meets the facts on its way to the
 * decision.
 *
 * Once recording, it is an ordinary settings row at the bottom.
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
  const toggle = (
    <Switch
      aria-labelledby="record-switch-label"
      aria-describedby={careful ? "record-facts" : undefined}
      checked={enabled ?? false}
      disabled={enabled === null}
      onChange={(e) => onChange(e.currentTarget.checked)}
    />
  );
  const note = enabled && !running && (
    <p className={styles.note}>{t("journal.restartToStart")}</p>
  );

  if (!careful) {
    return (
      <Section id="record" title={t("journal.recordTitle")}>
        <div className={styles.settingRow}>
          <div>
            <p id="record-switch-label" className={styles.settingLabel}>
              {t("journal.enabled")}
            </p>
            <p className={styles.muted}>{t("journal.recordDescription")}</p>
            <p className={styles.muted}>{t("journal.historyNote")}</p>
            {note}
          </div>
          {toggle}
        </div>
      </Section>
    );
  }

  return (
    <Section
      id="record"
      title={t("journal.recordTitle")}
      lead={t("journal.recordIntro")}
    >
      <div className={styles.careful}>
        <p className={styles.carefulHead}>{t("journal.readBeforeDeciding")}</p>
        <ul id="record-facts" className={styles.facts}>
          {FACTS.map((fact) => (
            <li key={fact}>
              {t(`journal.careful.${fact}`, { count: retentionDays })}
            </li>
          ))}
        </ul>
        <div className={styles.carefulDecision}>
          <div>
            <p id="record-switch-label" className={styles.settingLabel}>
              {t("journal.enabled")}
            </p>
            <p className={styles.muted}>
              {enabled ? t("journal.restartToStart") : t("journal.startsNext")}
            </p>
          </div>
          {toggle}
        </div>
      </div>
    </Section>
  );
}
