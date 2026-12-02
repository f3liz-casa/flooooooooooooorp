// SPDX-License-Identifier: MPL-2.0

/**
 * Pages grouped by topic, from the words of their titles. DRAFT.
 *
 * The method is the one tried on 575 real pages of six topics (design doc,
 * "話題でまとめる実験"): it found 16 groups, 91% of each from one topic.
 *
 * 1. Light words (為る, 居る, numbers, one kana, …) and the site's own name
 *    are left out.
 * 2. TF-IDF over the rest: a word in fewer than 2 pages, or in more than
 *    15% of them, is not used.
 * 3. Smoothing: each page borrows the words of its 10 nearest pages, so that
 *    a page on 敷金 and one on 内見 meet through the pages between them.
 * 4. Average-linkage clustering on cosine similarity, cut where the average
 *    similarity of two groups falls to 0.05 (a distance of 0.95).
 *
 * Average linkage is reducible, so the nearest-neighbour chain finds the
 * same tree as the plain algorithm in O(n²) time and memory.
 */

export type TopicDoc = {
  /** Anything that names the page for the caller (a visit key). */
  id: string;
  /** Its words (words.ts), already without the site's name. */
  words: string[];
};

export type TopicGroup = {
  /** The most typical words of the group, best first: a name for it. */
  label: string[];
  /** Indexes into the docs given, most typical first. */
  members: number[];
};

export type TopicOptions = {
  minDf: number;
  maxDfRatio: number;
  /**
   * A word in this many pages or fewer is never "too common": with a dozen
   * pages, a ratio alone would drop the one word a topic shares.
   */
  maxDfFloor: number;
  neighbours: number;
  smoothing: number;
  /** Groups whose average cosine similarity is above this are merged. */
  minSimilarity: number;
  /** Smaller groups are left out (they are "the rest"). */
  minGroupSize: number;
  labelWords: number;
};

export const DEFAULT_TOPIC_OPTIONS: TopicOptions = {
  minDf: 2,
  maxDfRatio: 0.15,
  maxDfFloor: 6,
  neighbours: 10,
  smoothing: 1.0,
  minSimilarity: 0.05,
  minGroupSize: 3,
  labelWords: 3,
};

/** Words that say nothing about a topic. Normal forms (words.ts). */
const LIGHT_WORDS = new Set(
  ("wikipedia ウィキペディア " +
    "為る 居る 見る 言う 成る 有る 来る 作る 御 さん こと 人 年 無い 出来る " +
    "行く 思う 化 的 方 等 物 事 時 中 後 前 今 日 月 版 編 回 件 選 様 達 " +
    "さま ちゃん くん 話 方法 まとめ 纏め 記事 ブログ blog com jp www https " +
    "http on twitter").split(" "),
);

/** False for a word too light to tell topics apart. */
export function isTopicWord(word: string): boolean {
  if (LIGHT_WORDS.has(word)) return false;
  return !/^(?:[0-9]+|[ぁ-ん]|[a-z])$/.test(word);
}

/** The labels of a host name (`www.nhk.or.jp` → www, nhk, or, jp): words to drop. */
export function hostWords(url: string): Set<string> {
  try {
    return new Set(new URL(url).hostname.toLowerCase().split("."));
  } catch {
    return new Set();
  }
}

/** A sparse vector: word index → weight. Titles have a dozen words, so rows are small. */
type Sparse = Map<number, number>;

/** TF-IDF (each word once per page), as sklearn's TfidfVectorizer with smooth_idf. */
function tfidf(docs: string[][], o: TopicOptions): Sparse[] {
  const n = docs.length;
  const df = new Map<string, number>();
  for (const d of docs) {
    for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
  }
  const maxDf = Math.max(o.maxDfRatio * n, o.maxDfFloor);
  const vocab = [...df.entries()]
    .filter(([, c]) => c >= o.minDf && c <= maxDf)
    .map(([w]) => w)
    .sort();
  const index = new Map(vocab.map((w, i) => [w, i]));
  return docs.map((d) => {
    const r: Sparse = new Map();
    for (const w of new Set(d)) {
      const i = index.get(w);
      if (i !== undefined) {
        r.set(i, Math.log((1 + n) / (1 + (df.get(w) ?? 0))) + 1);
      }
    }
    return normalize(r);
  });
}

function normalize(r: Sparse): Sparse {
  let s = 0;
  for (const x of r.values()) s += x * x;
  if (s > 0) {
    const k = 1 / Math.sqrt(s);
    for (const [i, x] of r) r.set(i, x * k);
  }
  return r;
}

function dot(a: Sparse, b: Sparse): number {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  let s = 0;
  for (const [i, x] of small) {
    const y = big.get(i);
    if (y !== undefined) s += x * y;
  }
  return s;
}

/** The full similarity matrix (row-major), through an inverted index. */
function similarities(rows: Sparse[]): Float64Array {
  const n = rows.length;
  const postings = new Map<number, [number, number][]>();
  rows.forEach((r, d) => {
    for (const [i, x] of r) {
      const list = postings.get(i);
      if (list) list.push([d, x]);
      else postings.set(i, [[d, x]]);
    }
  });
  const sim = new Float64Array(n * n);
  for (const list of postings.values()) {
    for (let p = 0; p < list.length; p++) {
      const [a, x] = list[p];
      for (let q = p + 1; q < list.length; q++) {
        const [b, y] = list[q];
        sim[a * n + b] += x * y;
        sim[b * n + a] += x * y;
      }
    }
  }
  return sim;
}

/** Each page plus a share of its nearest pages, weighted by how near. */
function smooth(rows: Sparse[], sim: Float64Array, o: TopicOptions): Sparse[] {
  if (o.smoothing <= 0 || o.neighbours <= 0) return rows;
  const n = rows.length;
  return rows.map((row, i) => {
    const near: [number, number][] = [];
    for (let j = 0; j < n; j++) if (j !== i) near.push([sim[i * n + j], j]);
    near.sort((a, b) => b[0] - a[0]);
    const top = near.slice(0, o.neighbours);
    const total = top.reduce((s, [v]) => s + Math.abs(v), 0);
    const r: Sparse = new Map(row);
    if (total > 0) {
      for (const [v, j] of top) {
        const w = (o.smoothing * v) / total;
        if (w === 0) continue;
        for (const [k, x] of rows[j]) r.set(k, (r.get(k) ?? 0) + w * x);
      }
    }
    return normalize(r);
  });
}

/**
 * Average-linkage merges (a, b, similarity), by the nearest-neighbour chain.
 * `sim` is the full similarity matrix, row-major; it is overwritten.
 */
function averageLinkage(
  sim: Float64Array,
  n: number,
): [number, number, number][] {
  const size = new Float64Array(n).fill(1);
  const alive = new Uint8Array(n).fill(1);
  const merges: [number, number, number][] = [];
  const chain: number[] = [];
  let remaining = n;
  while (remaining > 1) {
    if (chain.length === 0) chain.push(alive.indexOf(1));
    const a = chain[chain.length - 1];
    const prev = chain.length > 1 ? chain[chain.length - 2] : -1;
    // The nearest alive cluster to `a`; on a tie, prefer the previous one.
    let best = -1;
    let bestSim = -Infinity;
    for (let j = 0; j < n; j++) {
      if (j === a || !alive[j]) continue;
      const v = sim[a * n + j];
      if (v > bestSim || (v === bestSim && j === prev)) {
        best = j;
        bestSim = v;
      }
    }
    if (best === prev) {
      chain.pop();
      chain.pop();
      merges.push([Math.min(a, best), Math.max(a, best), bestSim]);
      // Merge `best` into `a` (Lance–Williams for the average).
      const na = size[a], nb = size[best];
      for (let k = 0; k < n; k++) {
        if (!alive[k] || k === a || k === best) continue;
        const v = (na * sim[a * n + k] + nb * sim[best * n + k]) / (na + nb);
        sim[a * n + k] = v;
        sim[k * n + a] = v;
      }
      size[a] = na + nb;
      alive[best] = 0;
      remaining--;
    } else {
      chain.push(best);
    }
  }
  return merges;
}

function find(parent: Int32Array, i: number): number {
  while (parent[i] !== i) {
    parent[i] = parent[parent[i]];
    i = parent[i];
  }
  return i;
}

/** Groups pages by topic. Pages in no group of `minGroupSize` are left out. */
export function groupByTopic(
  docs: TopicDoc[],
  options: Partial<TopicOptions> = {},
): TopicGroup[] {
  const o = { ...DEFAULT_TOPIC_OPTIONS, ...options };
  const n = docs.length;
  if (n < o.minGroupSize) return [];
  const words = docs.map((d) => d.words.filter(isTopicWord));
  const raw = tfidf(words, o);
  const rows = smooth(raw, similarities(raw), o);
  const sim = similarities(rows);
  // A cut of the tree is the merges above the similarity (average linkage is monotone).
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  for (const [a, b, s] of averageLinkage(sim, n)) {
    if (s > o.minSimilarity) parent[find(parent, b)] = find(parent, a);
  }
  const byRoot = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(parent, i);
    const list = byRoot.get(r);
    if (list) list.push(i);
    else byRoot.set(r, [i]);
  }

  const df = new Map<string, number>();
  for (const ws of words) {
    for (const w of new Set(ws)) df.set(w, (df.get(w) ?? 0) + 1);
  }
  const groups: TopicGroup[] = [];
  for (const members of byRoot.values()) {
    if (members.length < o.minGroupSize) continue;
    // Name: words common in the group and rare outside it.
    const tf = new Map<string, number>();
    for (const i of members) {
      for (const w of new Set(words[i])) tf.set(w, (tf.get(w) ?? 0) + 1);
    }
    const label = [...tf.entries()]
      .filter(([, c]) => c >= 2)
      .map((
        [w, c],
      ): [string, number] => [w, c * Math.log(n / (df.get(w) ?? 1))])
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, o.labelWords)
      .map(([w]) => w);
    // Most typical first: nearest to the group's centre.
    const centre: Sparse = new Map();
    for (const i of members) {
      for (const [k, x] of rows[i]) centre.set(k, (centre.get(k) ?? 0) + x);
    }
    const ordered = [...members].sort((a, b) =>
      dot(rows[b], centre) - dot(rows[a], centre)
    );
    groups.push({ label, members: ordered });
  }
  groups.sort((a, b) => b.members.length - a.members.length);
  return groups;
}

/**
 * The pages to group: every visit made in [from, to), with its words and
 * kind, one row per word. With a workspace, only visits of tabs that stayed
 * in it. DRAFT: not yet run through the door.
 */
export function topicPagesQuery(
  from: number,
  to: number,
  workspaceKey: string | null,
): { q: string; inputs: ["scalar", unknown][] } {
  const ws = workspaceKey !== null;
  return {
    q: `[:find ?v ?url ?title ?at ?w ?k
 :in $ ?from ?to${ws ? " ?ws" : ""}
 :where [?v :visit/at ?at] [(>= ?at ?from)] [(< ?at ?to)]
        ${
      ws ? "[?v :visit/tab ?tab] [?s :stay/tab ?tab] [?s :stay/ws ?ws]" : ""
    }
        [?v :visit/url ?url] [?v :visit/word ?w]
        [(get-else $ ?v :visit/title "") ?title]
        [(get-else $ ?v :visit/kind :site.kind/nora) ?k]]`,
    inputs: ws
      ? [["scalar", from], ["scalar", to], ["scalar", [
        "hosi/ref",
        workspaceKey,
      ]]]
      : [["scalar", from], ["scalar", to]],
  };
}

export type TopicPageRow = {
  visitKey: string;
  url: string;
  title: string;
  at: number;
  word: string;
  kind: string;
};

export type TopicPage = {
  visitKey: string;
  url: string;
  title: string;
  at: number;
  kind: string;
  words: string[];
};

/**
 * Rows → one page per URL (its newest visit, with the words of that visit),
 * newest first, at most `max` pages. The site's own name is not a word here.
 */
export function pagesFromRows(rows: TopicPageRow[], max: number): TopicPage[] {
  const byVisit = new Map<string, TopicPage>();
  for (const r of rows) {
    const page = byVisit.get(r.visitKey);
    if (page) page.words.push(r.word);
    else {
      byVisit.set(r.visitKey, {
        visitKey: r.visitKey,
        url: r.url,
        title: r.title,
        at: r.at,
        kind: r.kind,
        words: [r.word],
      });
    }
  }
  const byUrl = new Map<string, TopicPage>();
  for (const p of byVisit.values()) {
    const seen = byUrl.get(p.url);
    if (!seen || p.at > seen.at) byUrl.set(p.url, p);
  }
  return [...byUrl.values()]
    .sort((a, b) => b.at - a.at)
    .slice(0, max)
    .map((p) => {
      const host = hostWords(p.url);
      return { ...p, words: p.words.filter((w) => !host.has(w)) };
    });
}
