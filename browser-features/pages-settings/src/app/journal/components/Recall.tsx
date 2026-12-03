import React from "react";
import { useTranslation } from "react-i18next";
import { FolderPlus, Pencil, Search, Sparkles } from "lucide-react";
import {
  journalApi,
  type JournalRestoreResult,
  type JournalTopic,
  type JournalVisitHit,
} from "../dataManager.ts";
import {
  cleanTitle,
  DAY,
  groupName,
  hostOf,
  hueOf,
  startOfDay,
  useFormat,
} from "../format.ts";
import { CozyButton, Favicon, FaviconStack, Skeleton } from "./Visual.tsx";
import styles from "../journal.module.css";

type Period = "today" | "yesterday" | "week" | "month";
const PERIODS: Period[] = ["today", "yesterday", "week", "month"];

function rangeOf(period: Period): [number, number] {
  const today = startOfDay(Date.now());
  switch (period) {
    case "today":
      return [today, Date.now() + 1];
    case "yesterday":
      return [today - DAY, today];
    case "week":
      return [today - 6 * DAY, Date.now() + 1];
    case "month":
      return [today - 29 * DAY, Date.now() + 1];
  }
}

function PageLink(
  { hit, suffix = "" }: { hit: JournalVisitHit; suffix?: string },
) {
  const fmt = useFormat();
  return (
    <li>
      <a
        className={styles.pageLink}
        href={hit.url}
        target="_blank"
        rel="noreferrer"
      >
        <Favicon url={hit.url} />
        <span className={styles.tabText}>
          <span className={styles.tabTitle}>
            {cleanTitle(hit.title, hit.url, suffix)}
          </span>
          <span className={styles.tabHost}>
            {hostOf(hit.url)} · {fmt.time(hit.at)}
          </span>
        </span>
      </a>
    </li>
  );
}

/** "Open these as a new workspace", with its own result line. */
function OpenAsWorkspace(
  { name, pages }: { name: string; pages: JournalVisitHit[] },
) {
  const { t } = useTranslation();
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<JournalRestoreResult | null>(
    null,
  );
  return (
    <div className={styles.openAs}>
      <CozyButton
        tone="recall"
        disabled={busy || pages.length === 0}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await journalApi.openPages(
              name,
              pages.map((p) => ({ url: p.url, title: p.title })),
            );
            setResult(r);
          } catch (e) {
            setResult({ success: false, error: String(e) });
          } finally {
            setBusy(false);
          }
        }}
      >
        <FolderPlus size={15} aria-hidden="true" />
        {busy ? t("journal.opening") : t("journal.openAsWorkspace")}
      </CozyButton>
      <span role="status" aria-live="polite" className={styles.openAsStatus}>
        {result?.success && (
          <button
            type="button"
            className={styles.openWs}
            onClick={() => void journalApi.showWorkspace(name)}
          >
            {t("journal.openedAs", { name, count: pages.length })}
          </button>
        )}
        {result && !result.success && t("journal.errors.unknown", {
          code: result.error ?? "",
        })}
      </span>
    </div>
  );
}

/**
 * Renaming a topic. The name is kept with the topic's words, so the next
 * grouping (next week, next month) calls the same topic by it.
 */
function TopicNameForm(
  { topic, autoName, labelId, onDone }: {
    topic: JournalTopic;
    autoName: string;
    labelId: string;
    onDone: (name: string | null) => void;
  },
) {
  const { t } = useTranslation();
  const [value, setValue] = React.useState(topic.name ?? autoName);
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const inputId = `${labelId}-name`;
  const hintId = `${labelId}-hint`;

  const save = async (name: string) => {
    setBusy(true);
    setFailed(false);
    try {
      // The automatic name, unchanged, is no name of one's own.
      const own = name.trim() === autoName ? "" : name.trim();
      await journalApi.nameTopic(topic.signature, own);
      onDone(own === "" ? null : own);
    } catch (e) {
      console.error("[Journal]", "naming a topic", e);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className={styles.nameForm}
      onSubmit={(e) => {
        e.preventDefault();
        void save(value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onDone(topic.name);
      }}
    >
      <label className={styles.fieldLabel} htmlFor={inputId}>
        {t("journal.topicName.label")}
      </label>
      <input
        id={inputId}
        className={styles.nameInput}
        type="text"
        value={value}
        maxLength={40}
        autoFocus
        aria-describedby={hintId}
        onChange={(e) => setValue(e.currentTarget.value)}
      />
      <p id={hintId} className={styles.muted}>{t("journal.topicName.hint")}</p>
      <div className={styles.nameActions}>
        <CozyButton type="submit" tone="recall" disabled={busy}>
          {t("journal.topicName.save")}
        </CozyButton>
        <CozyButton disabled={busy} onClick={() => onDone(topic.name)}>
          {t("journal.cancel")}
        </CozyButton>
        {topic.name !== null && (
          <button
            type="button"
            className={styles.linkButton}
            disabled={busy}
            onClick={() => void save("")}
          >
            {t("journal.topicName.reset", { name: autoName })}
          </button>
        )}
      </div>
      {failed && (
        <p className={styles.errorBox} role="alert">
          {t("journal.topicName.failed")}
        </p>
      )}
    </form>
  );
}

function TopicCard(
  { topic, index }: { topic: JournalTopic; index: number },
) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState(false);
  const [own, setOwn] = React.useState<string | null>(topic.name);
  const editRef = React.useRef<HTMLButtonElement>(null);
  const autoName = groupName(topic.pages.map((p) => p.title), topic.label);
  const label = own ?? autoName;
  const suffix = topic.pages.every((p) => !p.title.endsWith(autoName))
    ? ""
    : autoName;
  const times = topic.pages.map((p) => p.at);
  const kinds = Object.entries(topic.kinds).sort((a, b) => b[1] - a[1])
    .slice(0, 3);
  const id = `topic-${topic.pages[0]?.visitKey ?? label}`;
  return (
    <article
      className={styles.topic}
      style={{
        "--hue": hueOf(topic.label[0] ?? ""),
        "--i": index,
        "--tilt": index % 2 === 0 ? "-0.6deg" : "0.6deg",
      } as React.CSSProperties}
      aria-labelledby={id}
    >
      <header className={styles.topicHead}>
        <FaviconStack urls={topic.pages.map((p) => p.url)} />
        <h4 id={id} className={styles.topicLabel}>{label}</h4>
        {!editing && (
          <button
            ref={editRef}
            type="button"
            className={styles.iconButton}
            aria-label={t("journal.topicName.edit", { name: label })}
            title={t("journal.topicName.edit", { name: label })}
            onClick={() => setEditing(true)}
          >
            <Pencil size={14} aria-hidden="true" />
          </button>
        )}
      </header>
      {own !== null && !editing && (
        <p className={styles.ownName}>
          {t("journal.topicName.yours", { auto: autoName })}
        </p>
      )}
      {editing && (
        <TopicNameForm
          topic={{ ...topic, name: own }}
          autoName={autoName}
          labelId={id}
          onDone={(name) => {
            setOwn(name);
            setEditing(false);
            // Back to the pencil, so keyboard users stay where they were.
            requestAnimationFrame(() => editRef.current?.focus());
          }}
        />
      )}
      <p className={styles.meta}>
        {t("journal.pagesCount", { count: topic.pages.length })} ·{" "}
        {fmt.span(Math.min(...times), Math.max(...times))}
      </p>
      <div className={styles.kinds}>
        {kinds.map(([kind, n]) => (
          <span key={kind} className={styles.kind}>
            {t(`journal.siteKind.${kind.split("/").pop()}`, {
              defaultValue: kind.split("/").pop(),
            })}
            <span className={styles.kindCount}>{n}</span>
          </span>
        ))}
      </div>
      <ul className={styles.pageList}>
        {topic.pages.slice(0, open ? 30 : 3).map((p) => (
          <PageLink key={p.visitKey} hit={p} suffix={suffix} />
        ))}
      </ul>
      <div className={styles.topicFoot}>
        {topic.pages.length > 3 && (
          <button
            type="button"
            className={styles.linkButton}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open
              ? t("journal.showLess")
              : t("journal.showAll", { count: topic.pages.length })}
          </button>
        )}
        <OpenAsWorkspace name={label} pages={topic.pages.slice(0, 30)} />
      </div>
    </article>
  );
}

export function Recall({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const [period, setPeriod] = React.useState<Period>("week");
  const [text, setText] = React.useState("");
  const [hits, setHits] = React.useState<JournalVisitHit[] | null>(null);
  const [topics, setTopics] = React.useState<JournalTopic[] | null>(null);

  React.useEffect(() => {
    if (!enabled) return;
    let live = true;
    setTopics(null);
    const [from, to] = rangeOf(period);
    journalApi.topics(from, to).then((x) => live && setTopics(x)).catch(() =>
      live && setTopics([])
    );
    return () => {
      live = false;
    };
  }, [enabled, period]);

  React.useEffect(() => {
    if (!enabled || text.trim() === "") {
      setHits(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      const [from, to] = rangeOf(period);
      journalApi.search(text, from, to).then((h) => live && setHits(h))
        .catch(() => live && setHits([]));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [enabled, text, period]);

  const days = React.useMemo(() => {
    const byDay = new Map<number, JournalVisitHit[]>();
    for (const h of hits ?? []) {
      const d = startOfDay(h.at);
      byDay.set(d, [...(byDay.get(d) ?? []), h]);
    }
    return [...byDay].sort((a, b) => b[0] - a[0]);
  }, [hits]);

  return (
    <section className={styles.block} aria-labelledby="recall-heading">
      <header className={styles.blockHead}>
        <span
          className={styles.blockIcon}
          data-tone="recall"
          aria-hidden="true"
        >
          <Search size={18} />
        </span>
        <h2 id="recall-heading">{t("journal.recallTitle")}</h2>
        <p className={styles.blockLead}>{t("journal.recallLead")}</p>
      </header>

      <div className={styles.recallControls}>
        <label className={styles.searchField}>
          <span className={styles.fieldLabel}>{t("journal.searchLabel")}</span>
          <span className={styles.searchWrap}>
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              data-testid="journal-search"
              value={text}
              disabled={!enabled}
              placeholder={t("journal.searchPlaceholder")}
              onChange={(e) => setText(e.currentTarget.value)}
            />
          </span>
        </label>
        <div className={styles.periodField}>
          <span id="journal-period-label" className={styles.fieldLabel}>
            {t("journal.period")}
          </span>
          <div
            className={styles.segmented}
            role="radiogroup"
            aria-labelledby="journal-period-label"
          >
            {PERIODS.map((p) => (
              <label key={p} data-checked={period === p ? "" : undefined}>
                <input
                  type="radio"
                  name="journal-period"
                  value={p}
                  checked={period === p}
                  onChange={() =>
                    setPeriod(p)}
                />
                {t(`journal.periods.${p}`)}
              </label>
            ))}
          </div>
        </div>
      </div>

      {hits !== null && (
        <div className={styles.results} aria-live="polite">
          <div className={styles.resultsHead}>
            <p>
              {hits.length === 0
                ? t("journal.noHits")
                : t("journal.hits", { count: hits.length })}
            </p>
            {hits.length > 0 && (
              <OpenAsWorkspace name={text.trim()} pages={hits.slice(0, 30)} />
            )}
          </div>
          {days.map(([day, list]) => (
            <section key={day} className={styles.dayGroup}>
              <h3 className={styles.dayHeading}>{fmt.day(day)}</h3>
              <ul className={styles.pageList}>
                {list.map((h) => <PageLink key={h.visitKey} hit={h} />)}
              </ul>
            </section>
          ))}
        </div>
      )}

      {hits === null && enabled && (
        <>
          <h3 className={styles.subHeading}>
            <Sparkles size={16} aria-hidden="true" />
            {t("journal.topicsOf", { period: t(`journal.periods.${period}`) })}
          </h3>
          {topics === null && <Skeleton rows={2} />}
          {topics?.length === 0 && (
            <p className={styles.muted}>{t("journal.noTopics")}</p>
          )}
          <div className={styles.topicGrid}>
            {(topics ?? []).slice(0, 9).map((topic, i) => (
              <TopicCard
                key={`${topic.pages[0]?.visitKey}:${topic.name ?? ""}`}
                topic={topic}
                index={i}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
