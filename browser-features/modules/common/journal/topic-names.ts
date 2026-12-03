// SPDX-License-Identifier: MPL-2.0

/**
 * Names people give to topics, kept so that the next grouping uses them.
 *
 * A topic is found again by its words, not by an id: next week's grouping
 * makes new groups, and the one about 引っ越し should still be called what
 * the person called it. Each topic carries a signature (the words most of
 * its pages share); a saved name goes to the topic whose signature overlaps
 * its own the most, if enough.
 */

import { isTopicWord } from "./topics.ts";

/** A name a person gave, with the words of the topic it was given to. */
export type TopicName = {
  words: string[];
  name: string;
  /** When it was given (ms). The oldest are dropped first. */
  at: number;
};

/** At most this many names are kept. */
export const MAX_TOPIC_NAMES = 200;
/** A name longer than this is cut. */
export const MAX_TOPIC_NAME_LENGTH = 40;
const SIGNATURE_WORDS = 8;

/**
 * The words most pages of a topic share, most shared first: what finds the
 * topic again. Only words in two pages or more (in every page, for one page).
 */
export function topicSignature(pageWords: string[][]): string[] {
  const counts = new Map<string, number>();
  for (const words of pageWords) {
    for (const w of new Set(words.filter(isTopicWord))) {
      counts.set(w, (counts.get(w) ?? 0) + 1);
    }
  }
  const floor = pageWords.length > 1 ? 2 : 1;
  return [...counts]
    .filter(([, c]) => c >= floor)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, SIGNATURE_WORDS)
    .map(([w]) => w);
}

/**
 * How much two signatures are the same topic, 0..1: the shared words over
 * the smaller signature. Below two shared words it is 0, unless a signature
 * has a single word and the other has it too.
 */
export function signatureOverlap(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const set = new Set(a);
  const shared = new Set(b.filter((w) => set.has(w))).size;
  const small = Math.min(new Set(a).size, new Set(b).size);
  if (shared < Math.min(2, small)) return 0;
  return shared / small;
}

function jaccard(a: string[], b: string[]): number {
  const sa = new Set(a);
  const sb = new Set(b);
  const shared = [...sa].filter((w) => sb.has(w)).length;
  return shared / (sa.size + sb.size - shared);
}

/** Overlap at or above this: the same topic. */
export const SAME_TOPIC = 0.5;

/**
 * For each signature, the name given to it, or null. Best pairs first; a
 * saved name goes to one topic at most, and newer names win a tie.
 */
export function namesFor(
  signatures: string[][],
  names: TopicName[],
): (string | null)[] {
  const pairs: { t: number; n: number; score: number; jaccard: number }[] = [];
  signatures.forEach((sig, t) => {
    names.forEach((saved, n) => {
      const score = signatureOverlap(sig, saved.words);
      if (score >= SAME_TOPIC) {
        pairs.push({ t, n, score, jaccard: jaccard(sig, saved.words) });
      }
    });
  });
  // Equal overlap: the topic with fewer words besides is the closer one.
  pairs.sort((x, y) =>
    y.score - x.score || y.jaccard - x.jaccard ||
    names[y.n].at - names[x.n].at || x.t - y.t
  );
  const out: (string | null)[] = signatures.map(() => null);
  const used = new Set<number>();
  for (const p of pairs) {
    if (out[p.t] !== null || used.has(p.n)) continue;
    out[p.t] = names[p.n].name;
    used.add(p.n);
  }
  return out;
}

/** A name as it is kept: one line, trimmed, not too long. */
export function cleanTopicName(name: string): string {
  return [...name.replace(/\s+/g, " ").trim()]
    .slice(0, MAX_TOPIC_NAME_LENGTH)
    .join("");
}

/**
 * The names after a person names the topic with `words`. A name already
 * kept for the same topic is replaced; an empty name removes it, and the
 * topic is named from its words again.
 */
export function rememberTopicName(
  names: TopicName[],
  words: string[],
  name: string,
  now: number,
): TopicName[] {
  const clean = cleanTopicName(name);
  const kept = names.filter((n) =>
    signatureOverlap(n.words, words) < SAME_TOPIC
  );
  if (clean === "" || words.length === 0) return kept;
  return [...kept, { words: [...words], name: clean, at: now }]
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_TOPIC_NAMES);
}

/** Names from their stored JSON; anything malformed is left out. */
export function parseTopicNames(json: string): TopicName[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: TopicName[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const { words, name, at } = item as Record<string, unknown>;
    if (
      !Array.isArray(words) || !words.every((w) => typeof w === "string") ||
      typeof name !== "string" || typeof at !== "number"
    ) continue;
    const clean = cleanTopicName(name);
    if (clean && words.length > 0) {
      out.push({ words: words as string[], name: clean, at });
    }
  }
  return out.slice(0, MAX_TOPIC_NAMES);
}
