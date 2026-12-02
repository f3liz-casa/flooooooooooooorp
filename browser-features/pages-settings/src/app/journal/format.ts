import React from "react";
import { useTranslation } from "react-i18next";

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const startOfDay = (t: number): number => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** " - X", " | X", "｜X": how titles end with their site's name. */
const SITE_SUFFIX = /(?:\s+[-–—|]\s+|\s*｜\s*)([^-–—|｜]+)$/;

/** The site name a title ends with, if it has one. */
export const siteSuffixOf = (title: string): string =>
  title.match(SITE_SUFFIX)?.[1].trim() ?? "";

/**
 * The title without the site name it ends with (Wikipedia always, others
 * when `suffix` is the one given): "清水寺 - Wikipedia" → "清水寺".
 */
export const cleanTitle = (
  title: string,
  url: string,
  suffix = "",
): string => {
  const t = title.trim();
  if (!t) return hostOf(url);
  const end = siteSuffixOf(t);
  if (end && (/^(wikipedia|ウィキペディア)$/i.test(end) || end === suffix)) {
    return t.replace(SITE_SUFFIX, "").trim() || t;
  }
  return t;
};

/**
 * A name for a group of pages: the site name most of their titles share
 * ("国税庁"), or else its words without numbers and single letters.
 */
export function groupName(titles: string[], words: string[]): string {
  const counts = new Map<string, number>();
  for (const title of titles) {
    const end = siteSuffixOf(title);
    if (end && !/^(wikipedia|ウィキペディア)$/i.test(end)) {
      counts.set(end, (counts.get(end) ?? 0) + 1);
    }
  }
  const [best, n] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  if (best && n >= Math.max(2, titles.length * 0.6)) return best;
  const kept = words.filter((w) =>
    ([...w].length >= 2 || /\p{Script=Han}/u.test(w)) &&
    !/^[\d.]+$/.test(w) && !/^no$/i.test(w)
  );
  // One kanji carries meaning (猫); one Latin letter or kana does not.
  return (kept.length > 0 ? kept : words).slice(0, 3).join("・");
}

/** Dates and times the way the reader writes them (ja: 12月2日（水） 午前11:19). */
export function useFormat() {
  const { i18n } = useTranslation();
  return React.useMemo(() => {
    const lang = i18n.language || "en-US";
    const ja = lang.startsWith("ja");
    const day = new Intl.DateTimeFormat(lang, {
      month: "long",
      day: "numeric",
      weekday: "short",
    });
    const time = new Intl.DateTimeFormat(lang, {
      hour: "numeric",
      minute: "2-digit",
      hour12: ja ? true : undefined,
    });
    const rel = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
    const relative = (t: number): string => {
      const diff = t - Date.now();
      const abs = Math.abs(diff);
      if (abs < MINUTE) return rel.format(0, "second");
      if (abs < HOUR) return rel.format(Math.round(diff / MINUTE), "minute");
      if (abs < DAY) return rel.format(Math.round(diff / HOUR), "hour");
      return rel.format(Math.round(diff / DAY), "day");
    };
    return {
      day: (t: number) => day.format(t),
      time: (t: number) => time.format(t),
      full: (t: number) => `${day.format(t)} ${time.format(t)}`,
      relative,
      span: (a: number, b: number) =>
        startOfDay(a) === startOfDay(b)
          ? `${day.format(a)} ${time.format(a)}〜${time.format(b)}`
          : `${day.format(a)}〜${day.format(b)}`,
    };
  }, [i18n.language]);
}

/** A steady color for a name: the same workspace looks the same everywhere. */
export function hueOf(name: string): number {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) % 360;
  return h;
}
