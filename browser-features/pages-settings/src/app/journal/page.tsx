import React from "react";
import { useTranslation } from "react-i18next";
import sections from "@/components/common/settings-sections.module.css";
import {
  getJournalEnabled,
  getJournalRetentionDays,
  journalApi,
  setJournalEnabled,
} from "./dataManager.ts";
import { Losses } from "./components/Losses.tsx";
import { Recall } from "./components/Recall.tsx";
import { Moment } from "./components/Moment.tsx";
import { RecordSettings } from "./components/RecordSettings.tsx";
import styles from "./journal.module.css";

/**
 * The browser journal, laid out like the other settings pages (a heading,
 * then sections divided by rules), by what people come here for:
 * 1. something is gone and they want it back (Losses),
 * 2. they want to find a page they saw (Recall),
 * 3. rarely, everything as it was at one moment (Moment).
 *
 * Most of the page is for skimming: headings that say what is there, one
 * line per page, numbers and times in their own column. Two places are for
 * reading closely, and look it: the choice to record (a framed panel, while
 * the journal is off) and replacing the open tabs (a dialog that says, in
 * numbers, what closes and what opens). Bringing tabs back only adds, so it
 * asks nothing.
 */
export default function Page() {
  const { t, i18n } = useTranslation();
  const [enabled, setEnabled] = React.useState<boolean | null>(null);
  const [running, setRunning] = React.useState(false);
  const [retentionDays, setRetentionDays] = React.useState(30);

  React.useEffect(() => {
    void getJournalEnabled().then(setEnabled);
    void getJournalRetentionDays().then(setRetentionDays);
    journalApi.status().then((s) => setRunning(s.enabled)).catch(() =>
      setRunning(false)
    );
  }, []);

  const active = enabled === true && running;
  // Until we know, keep the switch where it will most likely be: below.
  const careful = enabled !== null && !active;

  const record = (
    <RecordSettings
      enabled={enabled}
      running={running}
      careful={careful}
      retentionDays={retentionDays}
      onChange={(value) => {
        setEnabled(value);
        void setJournalEnabled(value);
      }}
    />
  );

  return (
    <div
      className={`floorp-settings-page ${sections.page} ${styles.page}`}
      lang={i18n.language || undefined}
    >
      {
        /* No description: the section headings below already say what the
          page is for, and a line saying it again teaches the eye to skip. */
      }
      <div className="floorp-page-header">
        <h1 className="floorp-page-heading">{t("pages.journal")}</h1>
      </div>
      <div className={sections.sections}>
        {careful && record}
        <Losses enabled={active} />
        <Recall enabled={active} />
        <Moment enabled={active} />
        {!careful && record}
      </div>
    </div>
  );
}
