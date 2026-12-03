import React from "react";
import { useTranslation } from "react-i18next";
import { FileText, Moon, RotateCcw, Sun, Sunrise, Sunset } from "lucide-react";
import { journalApi } from "../dataManager.ts";
import { startOfDay, useFormat } from "../format.ts";
import styles from "../journal.module.css";

type Sky = "morning" | "day" | "evening" | "night";

function skyOf(hour: number): Sky {
  if (hour >= 5 && hour < 10) return "morning";
  if (hour >= 10 && hour < 16) return "day";
  if (hour >= 16 && hour < 19) return "evening";
  return "night";
}

const SKY_ICON = { morning: Sunrise, day: Sun, evening: Sunset, night: Moon };

/** Today's page of the diary: the date, the sky, and a few small counts. */
export function DiaryHeader(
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

  const sky = skyOf(new Date(now).getHours());
  const SkyIcon = SKY_ICON[sky];

  return (
    <header className={styles.diary} data-sky={sky}>
      <span className={styles.diaryIcon} aria-hidden="true">
        <SkyIcon size={22} />
      </span>
      <div className={styles.diaryHeading}>
        <p className={styles.diaryDate}>
          <time dateTime={new Date(now).toISOString().slice(0, 10)}>
            {fmt.day(now)}
          </time>
          <span className={styles.diarySky}>{t(`journal.sky.${sky}`)}</span>
        </p>
        <h1 className={styles.diaryTitle}>{t("pages.journal")}</h1>
      </div>
      <p className={styles.diaryLead}>{t("journal.pageDescription")}</p>
      {enabled && (
        <ul className={styles.diaryBadges} aria-label={t("journal.todayLabel")}>
          <li className={styles.badgeChip}>
            <FileText size={14} aria-hidden="true" />
            {t("journal.todayPages", { count: pages ?? 0 })}
          </li>
          {lossCount !== null && (
            <li
              className={styles.badgeChip}
              data-gentle={lossCount > 0 ? "" : undefined}
            >
              <RotateCcw size={14} aria-hidden="true" />
              {lossCount > 0
                ? t("journal.lostCount", { count: lossCount })
                : t("journal.nothingLost")}
            </li>
          )}
        </ul>
      )}
    </header>
  );
}
