// SPDX-License-Identifier: MPL-2.0

/**
 * A rough kind for each site, for the browser journal. DRAFT.
 *
 * Thirteen kinds. The internal names say what a kind feels like rather than
 * a hard label ("politics" would be too blunt for government sites, public
 * procedures and parties together), and the UI shows a plain label.
 *
 * A kind is per host, not per page: a how-to video on YouTube is still
 * 遊び場. Rough on purpose.
 */

export const SITE_KINDS = [
  "hibi", //           日々       — 暮らし: weather, transit, maps, recipes, homes
  "hito-no-kiroku", // 人の記録   — ブログ・日記: personal blogs and diaries
  "idobata", //        井戸端     — SNS・掲示板: social, curation, forums, Q&A
  "kawaraban", //      かわら版   — ニュース: news and reporting
  "matsurigoto", //    まつりごと — 行政・公共: state, municipalities, assemblies, parties
  "manabiya", //       学び舎     — 調べもの・学び: dictionaries, encyclopedias, universities
  "kobo", //           工房       — 技術・開発: developer articles, code, docs
  "choba", //          帳場       — 仕事の道具: mail, chat, documents, calendars
  "ichiba", //         市場       — 買い物: shops, flea markets, price comparison
  "ryogaeya", //       両替屋     — お金: banks, brokers, cards, payments
  "tabiji", //         旅路       — 旅行・お出かけ: lodging, sightseeing, tickets
  "asobiba", //        遊び場     — 動画・エンタメ: video, music, manga, games
  "nora", //           のら       — そのほか: not classified yet
] as const;

export type SiteKind = typeof SITE_KINDS[number];

/** As written into hosigraph: a keyword (a JSON string that starts with ":"). */
export function siteKindKeyword(kind: SiteKind): string {
  return `:site.kind/${kind}`;
}

/** Labels for the UI. The i18n files carry the same under `browserJournal.siteKind`. */
export const SITE_KIND_LABELS_JA: Record<SiteKind, string> = {
  "hibi": "暮らし",
  "hito-no-kiroku": "ブログ・日記",
  "idobata": "SNS・掲示板",
  "kawaraban": "ニュース",
  "matsurigoto": "行政・公共",
  "manabiya": "調べもの・学び",
  "kobo": "技術・開発",
  "choba": "仕事の道具",
  "ichiba": "買い物",
  "ryogaeya": "お金",
  "tabiji": "旅行・お出かけ",
  "asobiba": "動画・エンタメ",
  "nora": "そのほか",
};

/** 1. Whole host names: a domain whose parts are of different kinds. */
const BY_HOST: Record<string, SiteKind> = {
  "news.yahoo.co.jp": "kawaraban",
  "chiebukuro.yahoo.co.jp": "idobata",
  "weather.yahoo.co.jp": "hibi",
  "transit.yahoo.co.jp": "hibi",
  "map.yahoo.co.jp": "hibi",
  "shopping.yahoo.co.jp": "ichiba",
  "auctions.yahoo.co.jp": "ichiba",
  "finance.yahoo.co.jp": "ryogaeya",
  "travel.rakuten.co.jp": "tabiji",
  "recipe.rakuten.co.jp": "hibi",
  "anond.hatelabo.jp": "hito-no-kiroku",
  "b.hatena.ne.jp": "idobata",
  "mail.google.com": "choba",
  "docs.google.com": "choba",
  "calendar.google.com": "choba",
  "drive.google.com": "choba",
  "maps.google.com": "hibi",
  "news.google.com": "kawaraban",
  "developer.mozilla.org": "kobo",
  "jstage.jst.go.jp": "manabiya",
  "news.livedoor.com": "kawaraban",
  "blog.livedoor.jp": "hito-no-kiroku",
};

/** 2. Registrable domains (eTLD+1). */
const BY_DOMAIN: Record<string, SiteKind> = {
  // 日々
  "tenki.jp": "hibi",
  "jorudan.co.jp": "hibi",
  "navitime.co.jp": "hibi",
  "cookpad.com": "hibi",
  "kurashiru.com": "hibi",
  "delishkitchen.tv": "hibi",
  "suumo.jp": "hibi",
  "homes.co.jp": "hibi",
  "tabelog.com": "hibi",
  "hotpepper.jp": "hibi",
  // 人の記録
  "hatenablog.com": "hito-no-kiroku",
  "hatenablog.jp": "hito-no-kiroku",
  "hateblo.jp": "hito-no-kiroku",
  "hatenadiary.jp": "hito-no-kiroku",
  "hatenadiary.com": "hito-no-kiroku",
  "note.com": "hito-no-kiroku",
  "ameblo.jp": "hito-no-kiroku",
  "blog.jp": "hito-no-kiroku",
  "livedoor.blog": "hito-no-kiroku",
  "fc2.com": "hito-no-kiroku",
  "seesaa.net": "hito-no-kiroku",
  "goo.ne.jp": "hito-no-kiroku",
  "medium.com": "hito-no-kiroku",
  "substack.com": "hito-no-kiroku",
  // 井戸端
  "x.com": "idobata",
  "twitter.com": "idobata",
  "togetter.com": "idobata",
  "posfie.com": "idobata",
  "5ch.net": "idobata",
  "2ch.sc": "idobata",
  "reddit.com": "idobata",
  "misskey.io": "idobata",
  "bsky.app": "idobata",
  "instagram.com": "idobata",
  "facebook.com": "idobata",
  "threads.net": "idobata",
  "oshiete.goo.ne.jp": "idobata",
  // かわら版
  "nhk.or.jp": "kawaraban",
  "asahi.com": "kawaraban",
  "yomiuri.co.jp": "kawaraban",
  "mainichi.jp": "kawaraban",
  "nikkei.com": "kawaraban",
  "sankei.com": "kawaraban",
  "tokyo-np.co.jp": "kawaraban",
  "kyodonews.jp": "kawaraban",
  "jiji.com": "kawaraban",
  "itmedia.co.jp": "kawaraban",
  "impress.co.jp": "kawaraban",
  "gigazine.net": "kawaraban",
  "publickey1.jp": "kawaraban",
  "toyokeizai.net": "kawaraban",
  "bunshun.jp": "kawaraban",
  "diamond.jp": "kawaraban",
  "president.jp": "kawaraban",
  "businessinsider.jp": "kawaraban",
  "cnn.co.jp": "kawaraban",
  "kyoto-np.co.jp": "kawaraban",
  "j-cast.com": "kawaraban",
  "huffingtonpost.jp": "kawaraban",
  "bbc.com": "kawaraban",
  "nytimes.com": "kawaraban",
  "reuters.com": "kawaraban",
  // まつりごと
  "jimin.jp": "matsurigoto",
  "cdp-japan.jp": "matsurigoto",
  "komei.or.jp": "matsurigoto",
  "jcp.or.jp": "matsurigoto",
  "o-ishin.jp": "matsurigoto",
  "new-kokumin.jp": "matsurigoto",
  "shugiin.go.jp": "matsurigoto",
  "sangiin.go.jp": "matsurigoto",
  // 学び舎
  "wikipedia.org": "manabiya",
  "weblio.jp": "manabiya",
  "kotobank.jp": "manabiya",
  "cinii.ac.jp": "manabiya",
  "arxiv.org": "manabiya",
  // 工房
  "github.com": "kobo",
  "gitlab.com": "kobo",
  "qiita.com": "kobo",
  "zenn.dev": "kobo",
  "stackoverflow.com": "kobo",
  "teratail.com": "kobo",
  "rust-lang.org": "kobo",
  "docs.rs": "kobo",
  "crates.io": "kobo",
  "npmjs.com": "kobo",
  "deno.com": "kobo",
  "mozilla.org": "kobo",
  // 帳場
  "slack.com": "choba",
  "notion.so": "choba",
  "office.com": "choba",
  "outlook.com": "choba",
  "chatwork.com": "choba",
  "zoom.us": "choba",
  // 市場
  "amazon.co.jp": "ichiba",
  "amazon.com": "ichiba",
  "rakuten.co.jp": "ichiba",
  "mercari.com": "ichiba",
  "kakaku.com": "ichiba",
  "yodobashi.com": "ichiba",
  "nitori-net.jp": "ichiba",
  "monotaro.com": "ichiba",
  // 両替屋
  "paypay.ne.jp": "ryogaeya",
  "mufg.jp": "ryogaeya",
  "smbc.co.jp": "ryogaeya",
  "mizuhobank.co.jp": "ryogaeya",
  "japanpost.jp": "ryogaeya",
  "sbisec.co.jp": "ryogaeya",
  "rakuten-sec.co.jp": "ryogaeya",
  "rakuten-bank.co.jp": "ryogaeya",
  "monex.co.jp": "ryogaeya",
  "minkabu.jp": "ryogaeya",
  // 旅路
  "jalan.net": "tabiji",
  "ikyu.com": "tabiji",
  "booking.com": "tabiji",
  "expedia.co.jp": "tabiji",
  "tripadvisor.jp": "tabiji",
  "jal.co.jp": "tabiji",
  "ana.co.jp": "tabiji",
  "eki-net.com": "tabiji",
  "smart-ex.jp": "tabiji",
  "kyoto.travel": "tabiji",
  // 遊び場
  "youtube.com": "asobiba",
  "nicovideo.jp": "asobiba",
  "pixiv.net": "asobiba",
  "netflix.com": "asobiba",
  "spotify.com": "asobiba",
  "twitch.tv": "asobiba",
  "abema.tv": "asobiba",
  "tver.jp": "asobiba",
  "shonenjumpplus.com": "asobiba",
  "dlsite.com": "asobiba",
  "steampowered.com": "asobiba",
};

/** 3. Endings of a host name. The first that matches wins. */
const BY_SUFFIX: [string, SiteKind][] = [
  [".go.jp", "matsurigoto"],
  [".lg.jp", "matsurigoto"],
  [".ac.jp", "manabiya"],
  [".ed.jp", "manabiya"],
  [".gov", "matsurigoto"],
  [".edu", "manabiya"],
];

/**
 * The kind of a host. `overrides` (base domain → kind) is what the person
 * chose; it wins over the tables.
 */
export function siteKindOf(
  host: string,
  baseDomain: string,
  overrides: ReadonlyMap<string, SiteKind> = new Map(),
): SiteKind {
  const h = host.toLowerCase().replace(/^www\./, "");
  const chosen = overrides.get(baseDomain.toLowerCase());
  if (chosen) return chosen;
  const byHost = BY_HOST[h];
  if (byHost) return byHost;
  // Every ending of the host, longest first. Not only down to the base
  // domain: Firefox's public suffix list has a private section, so the base
  // domain of a blog on hatenablog.com is the blog's whole host.
  for (
    let rest = h;
    rest.includes(".");
    rest = rest.slice(rest.indexOf(".") + 1)
  ) {
    const byDomain = BY_DOMAIN[rest];
    if (byDomain) return byDomain;
  }
  for (const [suffix, kind] of BY_SUFFIX) {
    if (h.endsWith(suffix)) return kind;
  }
  return "nora";
}
