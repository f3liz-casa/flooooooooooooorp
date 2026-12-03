// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import {
  assert,
  assertEquals,
  runTests,
  type TestCase,
} from "../../../chrome/test/utils/test_harness.ts";
import {
  CHUNK_CHARS,
  linesOfText,
  readingOfAnalysis,
  toHiragana,
  visitWords,
  wordDiff,
  wordOfLine,
  wordSearchQuery,
  wordsOfAnalysis,
} from "./words.ts";

const json = (v: unknown): string => JSON.stringify(v);

// Lines as `sudachi -a` printed them for real titles (sudachi.rs 0.7.1,
// SudachiDict small 20261015, mode A), cut to the first three columns.
const NEKO = [
  "ネコ\t名詞,普通名詞,一般,*,*,*\t猫",
  "動画\t名詞,普通名詞,一般,*,*,*\t動画",
  "が\t助詞,格助詞,*,*,*,*\tが",
  "来る\t動詞,非自立可能,*,*,カ行変格,終止形-一般\t来る",
  "。\t補助記号,句点,*,*,*,*\t。",
  " \t空白,*,*,*,*,*\t ",
];

function testNormalFormAndSkips(): void {
  assertEquals(
    json(wordsOfAnalysis(NEKO)),
    json(["猫", "動画", "来る"]),
    "normal forms; particles, punctuation and white space left out",
  );
}

function testAsciiStaysAsWritten(): void {
  assertEquals(
    wordOfLine("GitHub\t名詞,普通名詞,一般,*,*,*\tギットハブ"),
    "github",
    "an ASCII word is not replaced by its katakana normal form",
  );
  assertEquals(
    wordOfLine(".co.jp\t名詞,普通名詞,一般,*,*,*\t.co.jp"),
    "co.jp",
    "punctuation at the ends of an ASCII word goes",
  );
  assertEquals(
    wordOfLine("#\t補助記号,一般,*,*,*,*\t#"),
    null,
    "a symbol is not a word",
  );
}

function testNoLetterNoWord(): void {
  assertEquals(
    wordOfLine("\u200b:\u200b\t名詞,普通名詞,一般,*,*,*\t\u200b:\u200b"),
    null,
    "a noun with no letter or digit (custom emoji colons) is left out",
  );
}

function testLines(): void {
  assertEquals(json(linesOfText("a\nb\tc")), json(["a b c"]), "one line");
  const long = "あ".repeat(CHUNK_CHARS + 1);
  assertEquals(linesOfText(long).length, 2, "a long text goes in pieces");
  assertEquals(json(linesOfText("")), json([""]), "an empty text is one line");
}

function testVisitWords(): void {
  assertEquals(
    json(visitWords(["猫", "動画", "猫"], "youtube.com")),
    json(["猫", "動画", "youtube"]),
    "each word once, and the site's name",
  );
}

function testDiff(): void {
  const d = wordDiff(["a", "b"], ["b", "c"]);
  assertEquals(json(d), json({ added: ["c"], removed: ["a"] }), "diff");
}

function testSearchQuery(): void {
  const q = wordSearchQuery(["引っ越し", "見積"], {
    prefixLast: true,
    limit: 20,
  });
  assert(q !== null, "a query");
  assertEquals(
    json(q.inputs),
    json([["scalar", "引っ越し"]]),
    "whole words are inputs",
  );
  assert(
    q.q.includes('[(starts-with? ?wp "見積")]'),
    "the word being typed is a prefix",
  );
  assert(q.q.includes(":limit 20"), "limit");
  assertEquals(
    wordSearchQuery([], { prefixLast: true, limit: 5 }),
    null,
    "none",
  );
  const esc = wordSearchQuery(['a"b'], { prefixLast: true, limit: 5 });
  assert(
    esc?.q.includes('"a\\"b"') === true,
    "a quote in the prefix is escaped",
  );
}

// All eight columns of `-a`, written by hand after sudachi-cli's output.rs
// (surface, part of speech, normal form, dictionary form, reading,
// dictionary id, synonym groups, OOV); not printed by a real run.
const SETTEI = [
  "設定\t名詞,普通名詞,サ変可能,*,*,*\t設定\t設定\tセッテイ\t0\t[]\t",
  "を\t助詞,格助詞,*,*,*,*\tを\tを\tヲ\t0\t[]\t",
  "開く\t動詞,一般,*,*,五段-カ行,終止形-一般\t開く\t開く\tヒラク\t0\t[]\t",
  " \t空白,*,*,*,*,*\t \t \t \t0\t[]\t",
  "Floorp\t名詞,普通名詞,一般,*,*,*\tFloorp\tFloorp\tフロープ\t0\t[]\t",
  "ほげ\t名詞,普通名詞,一般,*,*,*\tほげ\tほげ\t\t-1\t[]\t(OOV)",
];

function testReading(): void {
  assertEquals(
    readingOfAnalysis(SETTEI),
    "せっていをひらくfloorpほげ",
    "readings in hiragana, ASCII as written, no white space",
  );
  assertEquals(toHiragana("ネコとーきょー"), "ねことーきょー", "katakana only");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "normal forms and skipped parts", fn: testNormalFormAndSkips },
    { name: "ASCII words", fn: testAsciiStaysAsWritten },
    { name: "no letter, no word", fn: testNoLetterNoWord },
    { name: "lines", fn: testLines },
    { name: "visit words", fn: testVisitWords },
    { name: "word diff", fn: testDiff },
    { name: "search query", fn: testSearchQuery },
    { name: "reading", fn: testReading },
  ];
  await runTests("journal/words.test.ts", tests);
}
