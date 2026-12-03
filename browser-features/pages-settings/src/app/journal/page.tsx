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
 * reading closely, and look it: the choice to record (a framed panel, when
 * the page opens with the journal off; the same panel is on the settings
 * home and the welcome page) and replacing the open tabs (a dialog that says, in
 * numbers, what closes and what opens). Bringing tabs back only adds, so it
 * asks nothing.
 */
export default function Page() {
  const { t, i18n } = useTranslation();
  const [enabled, setEnabled] = React.useState<boolean | null>(null);
  const [running, setRunning] = React.useState(false);
  const [retentionDays, setRetentionDays] = React.useState(30);
  const [hasRecords, setHasRecords] = React.useState(false);
  // Bumped when the records are deleted: the sections load again, empty.
  const [generation, setGeneration] = React.useState(0);
  // Whether the journal was recording when the page opened. The layout is
  // decided from this once and does not follow the switch, so turning it
  // off does not move the switch out from under the pointer.
  const [active, setActive] = React.useState<boolean | null>(null);

  React.useEffect(() => {
    void getJournalRetentionDays().then(setRetentionDays);
    void Promise.all([
      getJournalEnabled(),
      journalApi.status().catch(() => null),
    ]).then(([on, status]) => {
      const run = status?.enabled ?? false;
      setEnabled(on);
      setRunning(run);
      setHasRecords(status?.hasRecords ?? false);
      setActive(on && run);
    });
  }, []);

  // Not recording when the page opened: the choice is what this page is
  // about, so it comes first and is read before it is made.
  const careful = active === false;

  const record = (
    <RecordSettings
      enabled={enabled}
      running={running}
      careful={careful}
      retentionDays={retentionDays}
      hasRecords={hasRecords}
      onWiped={() => setGeneration((g) => g + 1)}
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
      {active !== null && (
        <div className={sections.sections}>
          {careful && record}
          <Losses key={`l${generation}`} enabled={active} />
          <Recall key={`r${generation}`} enabled={active} />
          <Moment key={`m${generation}`} enabled={active} />
          {!careful && record}
        </div>
      )}
    </div>
  );
}
