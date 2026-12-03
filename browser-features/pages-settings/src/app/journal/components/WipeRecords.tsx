import React from "react";
import { useTranslation } from "react-i18next";
import { ConfirmModal } from "@/components/common/ConfirmModal.tsx";
import { Button } from "@/components/common/button.tsx";
import { journalApi } from "../dataManager.ts";
import styles from "../journal.module.css";

/**
 * Deleting every record. It cannot be undone, so it asks, and the dialog
 * says what goes, what people may fear goes but does not (their tabs,
 * history, backups), and what happens to recording.
 */
export function WipeRecords(
  { recording, onWiped }: { recording: boolean; onWiped: () => void },
) {
  const { t } = useTranslation();
  const [confirm, setConfirm] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  const wipe = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await journalApi.wipe();
      setDone(true);
      onWiped();
    } catch (e) {
      console.error("[Journal] Deleting the records failed", e);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.settingRow}>
      <div>
        <p className={styles.settingLabel}>{t("journal.wipe.label")}</p>
        <p role="status" className={styles.muted}>
          {done && t("journal.wipe.done")}
        </p>
        {failed && (
          <p role="alert" className={styles.note}>{t("journal.wipe.failed")}</p>
        )}
      </div>
      {!done && (
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => setConfirm(true)}
        >
          {busy ? t("journal.wipe.busy") : t("journal.wipe.button")}
        </Button>
      )}
      {confirm && (
        <ConfirmModal
          isOpen
          onClose={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false);
            void wipe();
          }}
          title={t("journal.wipe.confirmTitle")}
          confirmText={t("journal.wipe.confirm")}
          cancelText={t("journal.cancel")}
          confirmVariant="danger"
        >
          <dl className={styles.consequences}>
            <div data-tone="loss">
              <dt>{t("journal.wipe.goes")}</dt>
              <dd>{t("journal.wipe.goesWhat")}</dd>
            </div>
            <div>
              <dt>{t("journal.wipe.stays")}</dt>
              <dd>{t("journal.wipe.staysWhat")}</dd>
            </div>
            {recording && (
              <div>
                <dt>{t("journal.wipe.recording")}</dt>
                <dd>{t("journal.wipe.recordingWhat")}</dd>
              </div>
            )}
            <div data-tone="loss">
              <dt>{t("journal.wipe.undo")}</dt>
              <dd>{t("journal.wipe.undoWhat")}</dd>
            </div>
          </dl>
        </ConfirmModal>
      )}
    </div>
  );
}
