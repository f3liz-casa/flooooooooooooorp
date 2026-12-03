// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import {
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";
import { romajiToHiragana } from "../utils/romaji.ts";

function testWords(): void {
  const cases: [string, string | null][] = [
    ["settei", "せってい"],
    ["konnichiha", "こんにちは"],
    ["shinbun", "しんぶん"],
    ["sinbun", "しんぶん"],
    ["toukyou", "とうきょう"],
    ["kan'i", "かんい"],
    ["honn", "ほん"],
    ["ti-mu", "ちーむ"],
  ];
  for (const [q, want] of cases) assertEquals(romajiToHiragana(q), want, q);
}

function testWhileTyping(): void {
  assertEquals(romajiToHiragana("sett"), "せっ", "a syllable being typed");
  assertEquals(romajiToHiragana("tab"), null, "too short to be a reading");
  assertEquals(romajiToHiragana("a"), null, "one kana");
}

function testNotRomaji(): void {
  assertEquals(romajiToHiragana("close"), null, "cl is no syllable");
  assertEquals(romajiToHiragana("設定"), null, "not latin");
  assertEquals(romajiToHiragana("a.b"), null, "punctuation");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "words", fn: testWords },
    { name: "while typing", fn: testWhileTyping },
    { name: "not romaji", fn: testNotRomaji },
  ];
  await runTests("command-palette/romaji.test.ts", tests);
}
