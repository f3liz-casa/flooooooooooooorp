import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/common/button.tsx";
import { JournalDecision } from "@/app/journal/components/JournalDecision.tsx";
import {
  getJournalChoice,
  getJournalRetentionDays,
  setJournalEnabled,
} from "@/app/journal/dataManager.ts";
import styles from "./home.module.css";

/**
 * The choice to record the browser journal, on the settings home until it
 * is made once (either way). Shown or not is decided when the page opens:
 * turning the switch on does not make it vanish under the pointer, and
 * the next visit does not show it again. "Don't record" is a choice too,
 * so it goes at once, as asked.
 */
export function JournalInvite() {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [retentionDays, setRetentionDays] = useState(30);

  useEffect(() => {
    let active = true;
    void Promise.all([getJournalChoice(), getJournalRetentionDays()]).then(
      ([choice, days]) => {
        if (!active) return;
        setRetentionDays(days);
        setShown(choice === null);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  if (!shown) return null;

  const choose = (value: boolean) => {
    setEnabled(value);
    setJournalEnabled(value).catch((error) =>
      console.error("[Settings:home] Saving the journal choice failed", error)
    );
  };

  return (
    <section aria-labelledby="journal-invite">
      <h2 id="journal-invite">{t("pages.journal")}</h2>
      {
        /* What it is for, then what it keeps: "a record" alone reads like a
          recording of the screen. */
      }
      <p className={styles.invitePurpose}>{t("journal.invite.lead")}</p>
      <p className={styles.inviteLead}>{t("journal.recordIntro")}</p>
      <JournalDecision
        id="home-journal"
        enabled={enabled}
        running={false}
        retentionDays={retentionDays}
        onChange={choose}
      >
        {enabled
          ? (
            <Link to="/features/journal" className={styles.inviteLink}>
              {t("journal.invite.open")}
            </Link>
          )
          : (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  choose(false);
                  setShown(false);
                }}
              >
                {t("journal.invite.notNow")}
              </Button>
              {/* The invite goes at once: say where the choice lives. */}
              <span className={styles.inviteLater}>
                {t("journal.invite.later")}
              </span>
            </>
          )}
      </JournalDecision>
    </section>
  );
}
