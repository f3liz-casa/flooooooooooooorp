import React from "react";
import { useTranslation } from "react-i18next";
import { DiaryHeader } from "./components/DiaryHeader.tsx";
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
 * The browser journal, by what people come here for:
 * 1. something is gone and they want it back (Losses: first, one button),
 * 2. they want to find a page they saw (Recall: search and topics),
 * 3. rarely, everything as it was at one moment (Moment: folded away).
 * Whether the journal records comes first while it does not (that is the
 * one choice to make, knowing what is kept), and last once it does.
 */
export default function Page() {
  const { i18n } = useTranslation();
  const [enabled, setEnabled] = React.useState<boolean | null>(null);
  const [running, setRunning] = React.useState(false);
  const [retentionDays, setRetentionDays] = React.useState(30);
  const [lossCount, setLossCount] = React.useState<number | null>(null);

  React.useEffect(() => {
    void getJournalEnabled().then(setEnabled);
    void getJournalRetentionDays().then(setRetentionDays);
    journalApi.status().then((s) => setRunning(s.enabled)).catch(() =>
      setRunning(false)
    );
  }, []);

  const active = enabled === true && running;
  // Until we know, keep the switch where it will most likely be: below.
  const prominent = enabled !== null && !active;

  const record = (
    <RecordSettings
      enabled={enabled}
      running={running}
      prominent={prominent}
      retentionDays={retentionDays}
      onChange={(value) => {
        setEnabled(value);
        void setJournalEnabled(value);
      }}
    />
  );

  return (
    <div
      className={`floorp-settings-page ${styles.page}`}
      lang={i18n.language || undefined}
    >
      <DiaryHeader enabled={active} lossCount={lossCount} />

      {prominent && record}
      <Losses enabled={active} onCount={setLossCount} />
      <Recall enabled={active} />
      <Moment enabled={active} />
      {!prominent && record}
    </div>
  );
}
