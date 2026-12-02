// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import {
  assertEquals,
  runTests,
  type TestCase,
} from "../../../chrome/test/utils/test_harness.ts";
import {
  SITE_KIND_LABELS_JA,
  SITE_KINDS,
  siteKindKeyword,
  siteKindOf,
} from "./site-kinds.ts";

function testHostBeatsDomain(): void {
  assertEquals(
    siteKindOf("news.yahoo.co.jp", "yahoo.co.jp"),
    "kawaraban",
    "news",
  );
  assertEquals(
    siteKindOf("chiebukuro.yahoo.co.jp", "yahoo.co.jp"),
    "idobata",
    "Q&A",
  );
  assertEquals(
    siteKindOf("www.yahoo.co.jp", "yahoo.co.jp"),
    "nora",
    "the portal itself",
  );
}

function testDomainAndSubdomains(): void {
  assertEquals(
    siteKindOf("tooni.hatenablog.com", "hatenablog.com"),
    "hito-no-kiroku",
    "a blog",
  );
  assertEquals(
    siteKindOf("ja.wikipedia.org", "wikipedia.org"),
    "manabiya",
    "wikipedia",
  );
  assertEquals(siteKindOf("www3.nhk.or.jp", "nhk.or.jp"), "kawaraban", "nhk");
  assertEquals(
    siteKindOf("oshiete.goo.ne.jp", "goo.ne.jp"),
    "idobata",
    "a host below a shared domain",
  );
  assertEquals(
    siteKindOf("blog.goo.ne.jp", "goo.ne.jp"),
    "hito-no-kiroku",
    "the rest of that domain",
  );
  assertEquals(
    siteKindOf("hajimerie.hatenablog.com", "hajimerie.hatenablog.com"),
    "hito-no-kiroku",
    "a base domain that is the whole host (a private public suffix)",
  );
}

function testSuffixes(): void {
  assertEquals(
    siteKindOf("www.nta.go.jp", "nta.go.jp"),
    "matsurigoto",
    "国税庁",
  );
  assertEquals(
    siteKindOf("www.city.kyoto.lg.jp", "city.kyoto.lg.jp"),
    "matsurigoto",
    "a city",
  );
  assertEquals(
    siteKindOf("www.kyoto-u.ac.jp", "kyoto-u.ac.jp"),
    "manabiya",
    "a university",
  );
  assertEquals(siteKindOf("example.org", "example.org"), "nora", "unknown");
}

function testOverride(): void {
  const mine = new Map([["github.com", "choba" as const]]);
  assertEquals(
    siteKindOf("github.com", "github.com", mine),
    "choba",
    "the person's choice wins",
  );
}

function testEveryKindHasALabel(): void {
  for (const k of SITE_KINDS) {
    assertEquals(typeof SITE_KIND_LABELS_JA[k], "string", `label for ${k}`);
  }
  assertEquals(
    siteKindKeyword("matsurigoto"),
    ":site.kind/matsurigoto",
    "keyword",
  );
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    { name: "a host beats its domain", fn: testHostBeatsDomain },
    { name: "domains and their subdomains", fn: testDomainAndSubdomains },
    { name: "suffixes", fn: testSuffixes },
    { name: "the person's choice", fn: testOverride },
    { name: "every kind has a label", fn: testEveryKindHasALabel },
  ];
  await runTests("journal/site-kinds.test.ts", tests);
}
