// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import {
  assert,
  assertEquals,
  runTests,
  type TestCase,
} from "../../../chrome/test/utils/test_harness.ts";
import {
  groupByTopic,
  hostWords,
  isTopicWord,
  pagesFromRows,
  topicPagesQuery,
} from "./topics.ts";

const json = (v: unknown): string => JSON.stringify(v);

/** Two topics that share no word, and pages that meet only through others. */
function sample(): { id: string; words: string[] }[] {
  const moving = [
    ["引っ越し", "見積もり", "業者"],
    ["引っ越し", "業者", "比較"],
    ["敷金", "退去", "賃貸"],
    ["賃貸", "内見", "物件"],
    ["引っ越し", "賃貸", "物件"],
    ["敷金", "賃貸", "引っ越し"],
  ];
  const cats = [
    ["猫", "子猫", "保護"],
    ["猫", "猫砂", "トイレ"],
    ["子猫", "保護", "譲渡"],
    ["猫", "キャット", "フード"],
    ["猫", "保護", "譲渡"],
    ["猫砂", "トイレ", "子猫"],
  ];
  const lone = [["確定", "申告"]];
  return [...moving, ...cats, ...lone].map((words, i) => ({
    id: String(i),
    words,
  }));
}

function testTwoTopics(): void {
  const groups = groupByTopic(sample(), { maxDfRatio: 1, neighbours: 3 });
  assertEquals(groups.length, 2, "two groups");
  const sets = groups.map((g) => g.members.slice().sort((a, b) => a - b));
  assert(
    sets.some((s) => json(s) === json([0, 1, 2, 3, 4, 5])),
    `moving pages together: ${json(sets)}`,
  );
  assert(
    sets.some((s) => json(s) === json([6, 7, 8, 9, 10, 11])),
    `cat pages together: ${json(sets)}`,
  );
  assert(
    !groups.some((g) => g.members.includes(12)),
    "a page with nothing in common is left out",
  );
}

function testLabels(): void {
  const groups = groupByTopic(sample(), { maxDfRatio: 1, neighbours: 3 });
  const cats = groups.find((g) => g.members.includes(6));
  assert(
    cats?.label.includes("猫") === true,
    `named by its words: ${json(cats?.label)}`,
  );
}

function testSmallCollection(): void {
  // 16 pages: "国税庁" is in 5 (31%), above the 15% ratio, under the floor.
  const docs = [
    ...["医療費", "青色", "寄附", "申告", "納税"].map((w, i) => ({
      id: `n${i}`,
      words: ["国税庁", w, "控除"],
    })),
    ...Array.from({ length: 11 }, (_, i) => ({
      id: `x${i}`,
      words: [`word${i}`, `other${i}`],
    })),
  ];
  const groups = groupByTopic(docs);
  assert(
    groups.some((g) => g.label.includes("国税庁")),
    "a small day still has its topic",
  );
}

function testTooFew(): void {
  assertEquals(
    groupByTopic([{ id: "a", words: ["猫"] }]).length,
    0,
    "nothing to group",
  );
}

function testLightWords(): void {
  assert(!isTopicWord("為る"), "a light verb");
  assert(!isTopicWord("2026"), "a number");
  assert(!isTopicWord("twitter"), "a site's boilerplate");
  assert(isTopicWord("敷金"), "a word of a topic");
}

function testHostWords(): void {
  assertEquals(
    json([...hostWords("https://www3.nhk.or.jp/news/")]),
    json(["www3", "nhk", "or", "jp"]),
    "labels of the host",
  );
}

function testPagesFromRows(): void {
  const rows = [
    {
      visitKey: "v1",
      url: "https://a.example/",
      title: "A",
      at: 1,
      word: "猫",
      kind: ":site.kind/nora",
    },
    {
      visitKey: "v1",
      url: "https://a.example/",
      title: "A",
      at: 1,
      word: "example",
      kind: ":site.kind/nora",
    },
    {
      visitKey: "v2",
      url: "https://a.example/",
      title: "A",
      at: 5,
      word: "子猫",
      kind: ":site.kind/nora",
    },
    {
      visitKey: "v3",
      url: "https://b.example/",
      title: "B",
      at: 3,
      word: "犬",
      kind: ":site.kind/nora",
    },
  ];
  const pages = pagesFromRows(rows, 10);
  assertEquals(
    json(pages.map((p) => p.visitKey)),
    json(["v2", "v3"]),
    "one per URL, newest first",
  );
  assertEquals(
    json(pagesFromRows(rows, 1).map((p) => p.visitKey)),
    json(["v2"]),
    "at most max",
  );
  const v1 = pagesFromRows(rows.slice(0, 2), 10)[0];
  assertEquals(json(v1.words), json(["猫"]), "the host's name is not a word");
}

function testQuery(): void {
  const q = topicPagesQuery(10, 20, "ws:w1");
  assert(q.q.includes("[?s :stay/ws ?ws]"), "workspace clause");
  assertEquals(q.inputs.length, 3, "from, to, workspace");
  assertEquals(topicPagesQuery(10, 20, null).inputs.length, 2, "no workspace");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "a small collection groups", fn: testSmallCollection },
    { name: "two topics come apart", fn: testTwoTopics },
    { name: "groups are named by their words", fn: testLabels },
    { name: "too few pages", fn: testTooFew },
    { name: "light words", fn: testLightWords },
    { name: "host words", fn: testHostWords },
    { name: "pages from rows", fn: testPagesFromRows },
    { name: "the query", fn: testQuery },
  ];
  await runTests("journal/topics.test.ts", tests);
}
