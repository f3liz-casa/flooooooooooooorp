import React from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/common/button.tsx";
import { Switch } from "@/components/common/switch.tsx";
import { ConfirmModal } from "@/components/common/ConfirmModal.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/common/card.tsx";
import {
  getJournalEnabled,
  type JournalActivity,
  journalApi,
  type JournalMoment,
  type JournalPreview,
  type JournalRestoreResult,
  type JournalTopic,
  type JournalVisitHit,
  type PreviewTab,
  setJournalEnabled,
} from "./dataManager.ts";
import styles from "./journal.module.css";

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const BUCKETS = 96; // 15 minutes each

const startOfDay = (t: number): number => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

function useFormat() {
  const { i18n } = useTranslation();
  return React.useMemo(() => {
    const lang = i18n.language || "en-US";
    const day = new Intl.DateTimeFormat(lang, {
      month: "long",
      day: "numeric",
      weekday: "short",
    });
    const time = new Intl.DateTimeFormat(lang, {
      hour: "2-digit",
      minute: "2-digit",
    });
    const full = new Intl.DateTimeFormat(lang, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    return {
      day: (t: number) => day.format(t),
      time: (t: number) => time.format(t),
      full: (t: number) => full.format(t),
    };
  }, [i18n.language]);
}

function SiteMark({ url }: { url: string }) {
  const host = hostOf(url);
  return (
    <span className={styles.siteMark} aria-hidden="true">
      {(host[0] ?? "?").toUpperCase()}
    </span>
  );
}

function TabRow({ tab }: { tab: PreviewTab }) {
  const { t } = useTranslation();
  return (
    <li className={styles.tabRow}>
      <SiteMark url={tab.url} />
      <span className={styles.tabText}>
        <span className={styles.tabTitle}>{tab.title || tab.url}</span>
        <span className={styles.tabHost}>{hostOf(tab.url)}</span>
      </span>
      {tab.pinned && <span className={styles.badge}>{t("journal.pinned")}
      </span>}
      {tab.userContextId > 0 && (
        <span className={styles.badge}>{t("journal.container")}</span>
      )}
      {tab.pages > 1 && (
        <span className={styles.pages}>
          {t("journal.pagesBack", { count: tab.pages - 1 })}
        </span>
      )}
    </li>
  );
}

// ---------------------------------------------------------------------------
// Time machine
// ---------------------------------------------------------------------------

function TimeMachine({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const [now, setNow] = React.useState(() => Date.now());
  const [day, setDay] = React.useState(() => startOfDay(Date.now()));
  const [at, setAt] = React.useState(() => Date.now());
  const [activity, setActivity] = React.useState<JournalActivity | null>(null);
  const [moments, setMoments] = React.useState<JournalMoment[]>([]);
  const [preview, setPreview] = React.useState<JournalPreview | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);
  const [result, setResult] = React.useState<
    { kind: "ok" | "error"; text: string } | null
  >(null);

  // The slider spans the whole day, like the strip above it; a time after
  // now is pulled back to now.
  const dayEnd = day + DAY;

  // New visits and checkpoints keep coming: refresh once a minute.
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  React.useEffect(() => {
    if (!enabled) return;
    let live = true;
    journalApi.activity(day, day + DAY, BUCKETS).then((a) => {
      if (live) setActivity(a);
    }).catch(() => live && setActivity(null));
    journalApi.moments(40).then((m) => live && setMoments(m)).catch(() => {});
    return () => {
      live = false;
    };
  }, [day, enabled, now]);

  React.useEffect(() => {
    if (!enabled) return;
    let live = true;
    setLoading(true);
    const timer = setTimeout(() => {
      journalApi.stateAt(at).then((p) => {
        if (live) setPreview(p);
      }).catch(() => live && setPreview(null)).finally(() =>
        live && setLoading(false)
      );
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [at, enabled]);

  const pick = (time: number) => {
    setResult(null);
    setAt(Math.min(time, Date.now()));
  };
  const goDay = (delta: number) => {
    const next = day + delta * DAY;
    if (next > Date.now()) return;
    setDay(next);
    setNow(Date.now());
    pick(Math.min(next + DAY - MINUTE, Date.now()));
  };

  const describe = (r: JournalRestoreResult): string => {
    if (!r.success) {
      return t(`journal.errors.${r.error ?? "unknown"}`, {
        defaultValue: t("journal.errors.unknown", { code: r.error ?? "" }),
      });
    }
    const opened = Math.max(0, (r.tabCount ?? 0) - (r.skippedCount ?? 0));
    return r.skippedCount
      ? t("journal.restoredSkipped", {
        count: opened,
        skipped: r.skippedCount,
      })
      : t("journal.restored", { count: opened });
  };

  const restore = async (how: "replace" | "add", workspaceId?: string) => {
    setBusy(true);
    setResult(null);
    try {
      const r = await journalApi.restoreAt(at, how, workspaceId);
      setResult({ kind: r.success ? "ok" : "error", text: describe(r) });
    } catch (e) {
      setResult({
        kind: "error",
        text: t("journal.errors.unknown", { code: String(e) }),
      });
    } finally {
      setBusy(false);
      setNow(Date.now());
    }
  };

  const groups = React.useMemo(() => {
    if (!preview) return [];
    const byWs = new Map<string | null, PreviewTab[]>();
    for (const tab of preview.tabs) {
      const list = byWs.get(tab.workspaceId);
      if (list) list.push(tab);
      else byWs.set(tab.workspaceId, [tab]);
    }
    return [...byWs].map(([id, tabs]) => ({
      id,
      ws: preview.workspaces.find((w) => w.workspaceId === id) ?? null,
      tabs,
    }));
  }, [preview]);

  const max = Math.max(1, ...(activity?.counts ?? [1]));
  const dayMoments = moments.filter((m) => m.at >= day && m.at < day + DAY);
  const cursor = ((at - day) / DAY) * 100;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("journal.timeMachine")}</CardTitle>
        <CardDescription>{t("journal.timeMachineDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        {!enabled
          ? <p className={styles.muted}>{t("journal.turnOnFirst")}</p>
          : (
            <div className={styles.machine}>
              <div className={styles.dayNav}>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => goDay(-1)}
                  aria-label={t("journal.previousDay")}
                >
                  ‹
                </Button>
                <span className={styles.dayLabel}>{fmt.day(day)}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={day + DAY > Date.now()}
                  onClick={() => goDay(1)}
                  aria-label={t("journal.nextDay")}
                >
                  ›
                </Button>
                <span className={styles.atLabel} data-testid="journal-at">
                  {fmt.time(at)}
                </span>
              </div>

              <div className={styles.strip} role="group">
                {(activity?.counts ?? new Array(BUCKETS).fill(0)).map((
                  n,
                  i,
                ) => {
                  const end = day + ((i + 1) * DAY) / BUCKETS;
                  const future = end - DAY / BUCKETS > Date.now();
                  return (
                    <button
                      type="button"
                      key={i}
                      className={styles.bar}
                      disabled={future}
                      title={`${fmt.time(end - DAY / BUCKETS)} · ${n}`}
                      onClick={() => pick(end - 1)}
                    >
                      <span
                        style={{
                          height: `${n === 0 ? 2 : 8 + (n / max) * 92}%`,
                        }}
                        data-empty={n === 0 ? "" : undefined}
                      />
                    </button>
                  );
                })}
                {dayMoments.map((m) => (
                  <span
                    key={m.at}
                    className={styles.momentTick}
                    style={{ left: `${((m.at - day) / DAY) * 100}%` }}
                    data-reason={m.reason}
                  />
                ))}
                {at >= day && at < day + DAY && (
                  <span
                    className={styles.cursor}
                    style={{ left: `${cursor}%` }}
                  />
                )}
              </div>
              <input
                className={styles.slider}
                type="range"
                min={day}
                max={dayEnd}
                step={MINUTE}
                value={Math.min(Math.max(at, day), dayEnd)}
                onChange={(e) => pick(Number(e.currentTarget.value))}
                aria-label={t("journal.pickTime")}
              />
              <div className={styles.hours} aria-hidden="true">
                {[0, 6, 12, 18, 24].map((h) => <span key={h}>{h}:00</span>)}
              </div>

              {moments.length > 0 && (
                <div className={styles.moments}>
                  <span className={styles.muted}>{t("journal.moments")}</span>
                  {moments.slice(0, 6).map((m) => (
                    <button
                      type="button"
                      key={m.at}
                      className={styles.chip}
                      data-active={Math.abs(m.at - at) < MINUTE
                        ? ""
                        : undefined}
                      onClick={() => {
                        setDay(startOfDay(m.at));
                        pick(m.at);
                      }}
                    >
                      {fmt.full(m.at)}
                      <span className={styles.chipCount}>
                        {t("journal.tabs", { count: m.tabCount })}
                      </span>
                      {m.reason === "shutdown" && (
                        <span className={styles.chipNote}>
                          {t("journal.atQuit")}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}

              <div
                className={styles.preview}
                data-loading={loading ? "" : undefined}
              >
                <div className={styles.previewHead}>
                  <span>
                    {t("journal.openAt", {
                      time: fmt.full(at),
                      count: preview?.tabs.length ?? 0,
                    })}
                  </span>
                  <span className={styles.actions}>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy || !preview?.tabs.length}
                      onClick={() => restore("add")}
                    >
                      {t("journal.addMissing")}
                    </Button>
                    <Button
                      size="sm"
                      disabled={busy || !preview?.tabs.length}
                      onClick={() => setConfirm(true)}
                    >
                      {t("journal.replace")}
                    </Button>
                  </span>
                </div>
                {result && (
                  <p
                    className={styles.result}
                    data-kind={result.kind}
                    role="status"
                  >
                    {result.text}
                  </p>
                )}
                {preview && preview.tabs.length === 0 && (
                  <p className={styles.muted}>{t("journal.nothingOpen")}</p>
                )}
                {groups.map((g) => (
                  <section key={g.id ?? "none"} className={styles.group}>
                    <header className={styles.groupHead}>
                      <span className={styles.groupName}>
                        {g.ws?.name || (g.id
                          ? t("journal.unnamedWorkspace")
                          : t("journal.noWorkspace"))}
                      </span>
                      {g.ws && !g.ws.exists && (
                        <span className={styles.badgeWarn}>
                          {t("journal.removedWorkspace")}
                        </span>
                      )}
                      <span className={styles.muted}>
                        {t("journal.tabs", { count: g.tabs.length })}
                      </span>
                      {g.id && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => restore("add", g.id ?? undefined)}
                        >
                          {t("journal.addThese")}
                        </Button>
                      )}
                    </header>
                    <ul className={styles.tabList}>
                      {g.tabs.slice(0, 8).map((tab, i) => (
                        <TabRow key={`${tab.url}-${i}`} tab={tab} />
                      ))}
                      {g.tabs.length > 8 && (
                        <li className={styles.more}>
                          {t("journal.andMore", { count: g.tabs.length - 8 })}
                        </li>
                      )}
                    </ul>
                  </section>
                ))}
              </div>
            </div>
          )}
        {confirm && (
          <ConfirmModal
            isOpen
            onClose={() => setConfirm(false)}
            onConfirm={() => {
              setConfirm(false);
              void restore("replace");
            }}
            title={t("journal.replaceConfirmTitle", { time: fmt.full(at) })}
            confirmText={t("journal.replace")}
            cancelText={t("journal.cancel")}
            confirmVariant="danger"
          >
            <p>{t("journal.replaceConfirmBody")}</p>
          </ConfirmModal>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Search and topics
// ---------------------------------------------------------------------------

function VisitLink({ hit }: { hit: JournalVisitHit }) {
  const fmt = useFormat();
  return (
    <li className={styles.hit}>
      <SiteMark url={hit.url} />
      <a
        className={styles.hitText}
        href={hit.url}
        target="_blank"
        rel="noreferrer"
      >
        <span className={styles.tabTitle}>{hit.title || hit.url}</span>
        <span className={styles.tabHost}>
          {hostOf(hit.url)} · {fmt.full(hit.at)}
        </span>
      </a>
    </li>
  );
}

function Search({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation();
  const [text, setText] = React.useState("");
  const [hits, setHits] = React.useState<JournalVisitHit[] | null>(null);

  React.useEffect(() => {
    if (!enabled || text.trim() === "") {
      setHits(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      journalApi.search(text).then((h) => live && setHits(h)).catch(() =>
        live && setHits([])
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text, enabled]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("journal.search")}</CardTitle>
        <CardDescription>{t("journal.searchDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <input
          className={styles.searchBox}
          type="search"
          data-testid="journal-search"
          value={text}
          disabled={!enabled}
          placeholder={t("journal.searchPlaceholder")}
          onChange={(e) => setText(e.currentTarget.value)}
        />
        {hits && hits.length === 0 && (
          <p className={styles.muted}>{t("journal.noHits")}</p>
        )}
        {hits && hits.length > 0 && (
          <ul className={styles.hits}>
            {hits.slice(0, 12).map((h) => (
              <VisitLink key={h.visitKey} hit={h} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function Topics({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation();
  const [topics, setTopics] = React.useState<JournalTopic[] | null>(null);
  const [open, setOpen] = React.useState<number | null>(null);

  React.useEffect(() => {
    if (!enabled) return;
    let live = true;
    const to = Date.now();
    journalApi.topics(to - 7 * DAY, to).then((x) => live && setTopics(x))
      .catch(() => live && setTopics([]));
    return () => {
      live = false;
    };
  }, [enabled]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("journal.topics")}</CardTitle>
        <CardDescription>{t("journal.topicsDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        {!topics && enabled && (
          <p className={styles.muted}>{t("journal.loading")}</p>
        )}
        {topics && topics.length === 0 && (
          <p className={styles.muted}>{t("journal.noTopics")}</p>
        )}
        <div className={styles.topicGrid}>
          {(topics ?? []).slice(0, 12).map((topic, i) => {
            const kinds = Object.entries(topic.kinds).sort((a, b) =>
              b[1] - a[1]
            ).slice(0, 2);
            return (
              <article key={i} className={styles.topic}>
                <button
                  type="button"
                  className={styles.topicHead}
                  onClick={() => setOpen(open === i ? null : i)}
                  aria-expanded={open === i}
                >
                  <span className={styles.topicLabel}>
                    {topic.label.slice(0, 3).join(" · ")}
                  </span>
                  <span className={styles.muted}>
                    {t("journal.pagesCount", { count: topic.pages.length })}
                  </span>
                </button>
                <div className={styles.kinds}>
                  {kinds.map(([kind]) => (
                    <span key={kind} className={styles.kind}>
                      {t(`journal.siteKind.${kind.split("/").pop()}`, {
                        defaultValue: kind.split("/").pop(),
                      })}
                    </span>
                  ))}
                </div>
                <ul className={styles.hits}>
                  {topic.pages.slice(0, open === i ? 12 : 3).map((p) => (
                    <VisitLink key={p.visitKey} hit={p} />
                  ))}
                </ul>
              </article>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------

export default function Page() {
  const { t } = useTranslation();
  const [enabled, setEnabled] = React.useState<boolean | null>(null);
  const [running, setRunning] = React.useState(false);

  React.useEffect(() => {
    void getJournalEnabled().then(setEnabled);
    journalApi.status().then((s) => setRunning(s.enabled)).catch(() =>
      setRunning(false)
    );
  }, []);

  const active = enabled === true && running;

  return (
    <div className={`floorp-settings-page ${styles.page}`}>
      <div className="floorp-page-header">
        <h1 className="floorp-page-heading">{t("pages.journal")}</h1>
        <p className="floorp-page-description">
          {t("journal.pageDescription")}
        </p>
      </div>
      <div className={styles.sections}>
        <Card>
          <CardHeader>
            <CardTitle>{t("journal.record")}</CardTitle>
            <CardDescription>{t("journal.recordDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <label className={styles.row}>
              <span>
                {t("journal.enabled")}
                {enabled && !running && (
                  <span className={styles.note}>
                    {t("journal.restartToStart")}
                  </span>
                )}
              </span>
              <Switch
                checked={enabled ?? false}
                disabled={enabled === null}
                onChange={(e) => {
                  const value = e.currentTarget.checked;
                  setEnabled(value);
                  void setJournalEnabled(value);
                }}
              />
            </label>
          </CardContent>
        </Card>
        <TimeMachine enabled={active} />
        <Search enabled={active} />
        <Topics enabled={active} />
      </div>
    </div>
  );
}
