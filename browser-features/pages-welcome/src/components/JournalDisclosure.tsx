import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { DecisionPanel } from "../../../../libs/ui/decision.tsx";
import { rpc } from "../lib/rpc/rpc.ts";
import styles from "../setup.module.css";

const JOURNAL_ENABLED_PREF = "floorp.journal.enabled";
const JOURNAL_RETENTION_PREF = "floorp.journal.retentionDays";
const DEFAULT_RETENTION_DAYS = 30;

/**
 * First-run choice for the browser journal. It is off until the person
 * turns it on, so the facts that would be guessed wrong come before the
 * switch, in the same panel as on the settings home and the journal page.
 * Leaving it untouched is not a "no": the settings home asks again once.
 */
export function JournalDisclosure() {
  const { t } = useTranslation();
  // What the journal is doing in this run: it reads the pref at startup.
  const [atStart, setAtStart] = useState<boolean | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [retentionDays, setRetentionDays] = useState(DEFAULT_RETENTION_DAYS);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([
      rpc.getBoolPref(JOURNAL_ENABLED_PREF),
      rpc.getIntPref(JOURNAL_RETENTION_PREF),
    ]).then(([on, days]) => {
      if (!active) return;
      setAtStart(on ?? false);
      setEnabled(on ?? false);
      if (typeof days === "number" && days > 0) setRetentionDays(days);
    }).catch((loadError) => {
      console.error("[Welcome] Failed to read the journal choice", loadError);
    });
    return () => {
      active = false;
    };
  }, []);

  if (atStart === null) return null;

  const choose = async (next: boolean) => {
    const previous = enabled;
    setEnabled(next);
    setError(false);
    try {
      await rpc.setBoolPref(JOURNAL_ENABLED_PREF, next);
    } catch (saveError) {
      console.error("[Welcome] Failed to save the journal choice", saveError);
      setEnabled(previous);
      setError(true);
    }
  };

  // Turning it on waits for the next start; turning it off stops at once,
  // as one would guess, so that needs no line.
  const hint = !enabled
    ? (atStart ? undefined : t("setupV5.journalStartsNext"))
    : (atStart ? undefined : t("setupV5.journalRestartToStart"));

  return (
    <section className={styles.section}>
      <h2>{t("setupV5.journalTitle")}</h2>
      {
        /* What it is for, then what it keeps: "a record" alone reads like a
          recording of the screen. */
      }
      <p>{t("setupV5.journalPurpose")}</p>
      <p className={styles.muted}>{t("setupV5.journalWhat")}</p>
      <DecisionPanel
        id="welcome-journal"
        facts={[
          t("setupV5.journalSearchWords"),
          t("setupV5.journalKeeping", { count: retentionDays }),
          t("setupV5.journalRemovable"),
          t("setupV5.journalVisible"),
        ]}
        label={t("setupV5.journalEnable")}
        badge={t("setupV5.journalBeta")}
        hint={hint}
        checked={enabled}
        onChange={(next) => void choose(next)}
      />
      {error && <p role="alert" className={styles.error}>{t("ui.saveError")}
      </p>}
    </section>
  );
}
