import React from "react";
import { useTranslation } from "react-i18next";
import { journalApi } from "../dataManager.ts";
import { startOfDay, useFormat } from "../format.ts";
import styles from "../journal.module.css";

/**
 * The page's heading, as on every settings page, and under it one line of
 * today: the date, the pages seen, and how many things can come back.
 */
export function PageHeader(
  { enabled, lossCount }: { enabled: boolean; lossCount: number | null },
) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const [now, setNow] = React.useState(() => Date.now());
  const [pages, setPages] = React.useState<number | null>(null);

  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => clearInterval(timer);
  }, []);
  React.useEffect(() => {
    if (!enabled) return;
    journalApi.dayStats(startOfDay(Date.now()), Date.now())
      .then((s) => setPages(s.pages)).catch(() => setPages(null));
  }, [enabled, now]);

  return (
    <div className="floorp-page-header">
      <h1 className="floorp-page-heading">{t("pages.journal")}</h1>
      <p className="floorp-page-description">
        {t("journal.pageDescription")}
      </p>
      {enabled && (
        <p className={styles.today} aria-label={t("journal.todayLabel")}>
          <time dateTime={new Date(now).toISOString().slice(0, 10)}>
            {fmt.day(now)}
          </time>
          <span>{t("journal.todayPages", { count: pages ?? 0 })}</span>
          {lossCount !== null && (
            <span>
              {lossCount > 0
                ? t("journal.lostCount", { count: lossCount })
                : t("journal.nothingLost")}
            </span>
          )}
        </p>
      )}
    </div>
  );
}
