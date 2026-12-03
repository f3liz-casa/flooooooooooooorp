// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import {
  assert,
  assertEquals,
  runTests,
  type TestCase,
} from "../../../chrome/test/utils/test_harness.ts";
import {
  cleanTopicName,
  MAX_TOPIC_NAMES,
  namesFor,
  parseTopicNames,
  rememberTopicName,
  signatureOverlap,
  type TopicName,
  topicSignature,
} from "./topic-names.ts";

const json = (v: unknown): string => JSON.stringify(v);

function testSignature(): void {
  const sig = topicSignature([
    ["引っ越し", "業者", "見積もり"],
    ["引っ越し", "業者", "比較"],
    ["引っ越し", "賃貸", "1"],
  ]);
  assertEquals(
    json(sig),
    json(["引っ越し", "業者"]),
    "shared words, most first",
  );
  assertEquals(
    json(topicSignature([["猫", "為る"]])),
    json(["猫"]),
    "one page: its words, without light ones",
  );
}

function testOverlap(): void {
  assertEquals(
    signatureOverlap(["a", "b", "c"], ["a", "b", "x", "y"]),
    2 / 3,
    "shared over the smaller",
  );
  assertEquals(signatureOverlap(["a", "b"], ["a", "x"]), 0, "one shared word");
  assertEquals(signatureOverlap(["猫"], ["猫", "犬"]), 1, "single word");
  assertEquals(signatureOverlap([], ["a"]), 0, "empty");
}

function testNamesFor(): void {
  const names: TopicName[] = [
    { words: ["引っ越し", "業者", "賃貸"], name: "新居さがし", at: 1 },
    { words: ["確定申告", "控除"], name: "税金", at: 2 },
  ];
  const out = namesFor([
    ["確定申告", "控除", "国税庁"],
    ["猫", "犬"],
    ["引っ越し", "賃貸", "敷金", "内見"],
  ], names);
  assertEquals(
    json(out),
    json(["税金", null, "新居さがし"]),
    "each name finds its topic",
  );
}

function testOneNameOneTopic(): void {
  const names: TopicName[] = [{ words: ["a", "b"], name: "AB", at: 1 }];
  const out = namesFor([["a", "b", "c"], ["a", "b"]], names);
  assertEquals(json(out), json([null, "AB"]), "the closer topic gets it");
}

function testRemember(): void {
  let names = rememberTopicName([], ["a", "b", "c"], "  最初の\n名前 ", 1);
  assertEquals(
    json(names.map((n) => n.name)),
    json(["最初の 名前"]),
    "one line, trimmed",
  );
  names = rememberTopicName(names, ["a", "b", "d"], "直した", 2);
  assertEquals(json(names.map((n) => n.name)), json(["直した"]), "replaced");
  names = rememberTopicName(names, ["x", "y"], "別の話題", 3);
  assertEquals(names.length, 2, "another topic is kept beside it");
  names = rememberTopicName(names, ["a", "b"], "", 4);
  assertEquals(json(names.map((n) => n.name)), json(["別の話題"]), "removed");

  let many: TopicName[] = [];
  for (let i = 0; i <= MAX_TOPIC_NAMES; i++) {
    many = rememberTopicName(many, [`w${i}`, `v${i}`], `n${i}`, i);
  }
  assertEquals(many.length, MAX_TOPIC_NAMES, "capped");
  assert(!many.some((n) => n.name === "n0"), "the oldest goes first");
}

function testClean(): void {
  assertEquals([...cleanTopicName("あ".repeat(100))].length, 40, "cut");
}

function testParse(): void {
  assertEquals(json(parseTopicNames("not json")), "[]", "not json");
  assertEquals(json(parseTopicNames('{"a":1}')), "[]", "not a list");
  const ok = parseTopicNames(
    json([
      { words: ["a", "b"], name: "AB", at: 1 },
      { words: "a", name: "bad", at: 1 },
      { words: ["c"], name: "  ", at: 1 },
    ]),
  );
  assertEquals(json(ok.map((n) => n.name)), json(["AB"]), "malformed left out");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "signature", fn: testSignature },
    { name: "overlap", fn: testOverlap },
    { name: "names go to their topics", fn: testNamesFor },
    { name: "one name, one topic", fn: testOneNameOneTopic },
    { name: "remember a name", fn: testRemember },
    { name: "clean a name", fn: testClean },
    { name: "parse stored names", fn: testParse },
  ];
  await runTests("journal/topic-names.test.ts", tests);
}
