// SPDX-License-Identifier: MPL-2.0

/**
 * Japanese words for the browser journal, from Sudachi. DRAFT.
 *
 * khana-rkt does not take a `fulltext` attribute through hosigraph yet, and
 * the stdio door has no tokenizer option. So the words are made here, in
 * Floorp, by a resident `sudachi` (sudachi.rs) process, and written as an
 * ordinary attribute: `visit/word`, a string, cardinality many. A search is
 * then plain Datalog (`[?v :visit/word "猫"]`, one clause per word = AND),
 * and a word being typed is a prefix (`starts-with?`), which khana-rkt reads
 * as a range of its sorted index.
 *
 * The rules of what a word is are those of hosigraph's
 * example/hosi-mikke (`wordsOfAnalysis`), so the two agree:
 * - the normal form of each word, lower-cased (食べました → 食べる,
 *   引越し → 引っ越し, ネコ → 猫);
 * - a word of ASCII letters and digits stays as written, lower-cased (the
 *   normal form of `Hello` is ハロー);
 * - particles, auxiliary verbs, punctuation and white space are left out,
 *   and so is a "word" with no letter or digit in it.
 */

/** `sudachi -a` prints one line per word: surface, part of speech, normal form, … */
const SKIPPED_POS = new Set(["助詞", "助動詞", "補助記号", "空白"]);

/** The most characters of one text sent as one line (sudachi refuses a line that is too long). */
export const CHUNK_CHARS = 3000;

/** The split mode. A (the short unit) found the most in hosi-mikke's tries. */
export type SplitMode = "A" | "B" | "C";

/** Bumped when the rules below change: the words of old visits are then stale. */
export const WORD_RULES_VERSION = 1;

/** The lines one text is sent as: a newline is a space, a long text goes in pieces. */
export function linesOfText(text: string): string[] {
  const flat = text.replace(/[\r\n\t]/g, " ");
  if (flat.length === 0) return [""];
  const chars = [...flat];
  const lines: string[] = [];
  for (let i = 0; i < chars.length; i += CHUNK_CHARS) {
    lines.push(chars.slice(i, i + CHUNK_CHARS).join(""));
  }
  return lines;
}

// deno-lint-ignore no-control-regex
const ASCII_ONLY = /^[\x00-\x7f]*$/;
const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** The word of one analysis line, or null when it is not a word to keep. */
export function wordOfLine(line: string): string | null {
  const [surface, pos, norm] = line.split("\t");
  if (surface === undefined || pos === undefined || norm === undefined) {
    return null;
  }
  if (surface.trim() === "") return null;
  if (SKIPPED_POS.has(pos.split(",")[0])) return null;
  const ascii = ASCII_ONLY.test(surface);
  const chosen = ascii || norm === "" ? surface : norm;
  // Floorp's one change to hosi-mikke's rules: an ASCII word loses the
  // punctuation at its ends, so that `.co.jp` in "Amazon.co.jp" is `co.jp`,
  // and `#65` is `65`.
  const word =
    (ascii ? chosen.replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, "") : chosen)
      .toLowerCase();
  return HAS_LETTER_OR_DIGIT.test(word) ? word : null;
}

/** The words of one document (the lines before its EOS). */
export function wordsOfAnalysis(lines: string[]): string[] {
  const words: string[] = [];
  for (const line of lines) {
    const w = wordOfLine(line);
    if (w !== null) words.push(w);
  }
  return words;
}

/** Katakana to hiragana; ー and everything else stay. */
export function toHiragana(text: string): string {
  return text.replace(
    /[\u30a1-\u30f6]/g,
    (c) => String.fromCharCode(c.charCodeAt(0) - 0x60),
  );
}

/**
 * How one document reads, in hiragana: what someone types before converting
 * (設定を開く → せっていをひらく, 引越し and 引っ越し → ひっこし). `-a`
 * prints the reading in katakana in the fifth column (surface, part of
 * speech, normal form, dictionary form, reading, dictionary id, synonym
 * groups, `(OOV)`). ASCII stays as written, lower-cased; white space is left
 * out; a word with no reading reads as it is written.
 */
export function readingOfAnalysis(lines: string[]): string {
  let reading = "";
  for (const line of lines) {
    const cols = line.split("\t");
    const surface = cols[0] ?? "";
    if (surface.trim() === "") continue;
    const read = cols[4] ?? "";
    const known = read !== "" && cols[7] !== "(OOV)";
    reading += ASCII_ONLY.test(surface) || !known
      ? toHiragana(surface.toLowerCase())
      : toHiragana(read);
  }
  return reading.replace(/\s+/g, "");
}

/** Each word once, in the order first seen. */
export function uniqueWords(words: string[]): string[] {
  return [...new Set(words)];
}

/**
 * The words a visit is found by: the words of its title, and the name of its
 * site (github for github.com, so that "github" finds it whatever the title).
 */
export function visitWords(titleWords: string[], baseDomain: string): string[] {
  const site = baseDomain.split(".")[0]?.toLowerCase() ?? "";
  return uniqueWords(site ? [...titleWords, site] : titleWords);
}

/** What changed between the words a visit had and the words it has now. */
export function wordDiff(
  before: string[],
  after: string[],
): { added: string[]; removed: string[] } {
  const b = new Set(before);
  const a = new Set(after);
  return {
    added: [...a].filter((w) => !b.has(w)),
    removed: [...b].filter((w) => !a.has(w)),
  };
}

/** Escapes a string for an EDN string literal inside a query. */
function ednString(s: string): string {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * Visits that have every word of `words`; the last word may be still being
 * typed, so it is matched as a prefix. Newest first.
 *
 * The words are inputs, never spliced into the query, except the prefix,
 * which `starts-with?` needs as a constant to read it as an index range.
 */
export function wordSearchQuery(
  words: string[],
  options: { prefixLast: boolean; limit: number },
): { q: string; inputs: ["scalar", string][] } | null {
  if (words.length === 0) return null;
  const exact = options.prefixLast ? words.slice(0, -1) : words;
  const prefix = options.prefixLast ? words.at(-1) ?? null : null;
  const ins = exact.map((_, i) => `?w${i}`);
  const clauses = exact.map((_, i) => `[?v :visit/word ?w${i}]`);
  if (prefix !== null) {
    clauses.push(
      `[?v :visit/word ?wp] [(starts-with? ?wp ${ednString(prefix)})]`,
    );
  }
  const limit = Math.max(1, Math.min(500, Math.floor(options.limit)));
  return {
    q: `[:find ?v ?url ?title ?at
 :in $ ${ins.join(" ")}
 :where ${clauses.join(" ")}
        [?v :visit/url ?url] [?v :visit/at ?at]
        [(get-else $ ?v :visit/title "") ?title]
 :order-by [?at :desc ?v :desc] :limit ${limit}]`,
    inputs: exact.map((w): ["scalar", string] => ["scalar", w]),
  };
}
