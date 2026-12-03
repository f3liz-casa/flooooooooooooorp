// SPDX-License-Identifier: MPL-2.0

/**
 * Romaji to hiragana, for a query typed with the IME off: settei → せってい,
 * so that it meets the readings of Japanese titles and commands. Hepburn and
 * kunrei spellings both work (shi/si, tsu/tu, fu/hu, ji/zi).
 */

const TABLE: Readonly<Record<string, string>> = {
  a: "あ",
  i: "い",
  u: "う",
  e: "え",
  o: "お",
  ka: "か",
  ki: "き",
  ku: "く",
  ke: "け",
  ko: "こ",
  ga: "が",
  gi: "ぎ",
  gu: "ぐ",
  ge: "げ",
  go: "ご",
  sa: "さ",
  si: "し",
  shi: "し",
  su: "す",
  se: "せ",
  so: "そ",
  za: "ざ",
  zi: "じ",
  ji: "じ",
  zu: "ず",
  ze: "ぜ",
  zo: "ぞ",
  ta: "た",
  ti: "ち",
  chi: "ち",
  tu: "つ",
  tsu: "つ",
  te: "て",
  to: "と",
  da: "だ",
  di: "ぢ",
  du: "づ",
  de: "で",
  do: "ど",
  na: "な",
  ni: "に",
  nu: "ぬ",
  ne: "ね",
  no: "の",
  ha: "は",
  hi: "ひ",
  hu: "ふ",
  fu: "ふ",
  he: "へ",
  ho: "ほ",
  ba: "ば",
  bi: "び",
  bu: "ぶ",
  be: "べ",
  bo: "ぼ",
  pa: "ぱ",
  pi: "ぴ",
  pu: "ぷ",
  pe: "ぺ",
  po: "ぽ",
  ma: "ま",
  mi: "み",
  mu: "む",
  me: "め",
  mo: "も",
  ya: "や",
  yu: "ゆ",
  yo: "よ",
  ra: "ら",
  ri: "り",
  ru: "る",
  re: "れ",
  ro: "ろ",
  wa: "わ",
  wo: "を",
  kya: "きゃ",
  kyu: "きゅ",
  kyo: "きょ",
  gya: "ぎゃ",
  gyu: "ぎゅ",
  gyo: "ぎょ",
  sha: "しゃ",
  shu: "しゅ",
  sho: "しょ",
  she: "しぇ",
  sya: "しゃ",
  syu: "しゅ",
  syo: "しょ",
  ja: "じゃ",
  ju: "じゅ",
  jo: "じょ",
  je: "じぇ",
  zya: "じゃ",
  zyu: "じゅ",
  zyo: "じょ",
  cha: "ちゃ",
  chu: "ちゅ",
  cho: "ちょ",
  che: "ちぇ",
  tya: "ちゃ",
  tyu: "ちゅ",
  tyo: "ちょ",
  nya: "にゃ",
  nyu: "にゅ",
  nyo: "にょ",
  hya: "ひゃ",
  hyu: "ひゅ",
  hyo: "ひょ",
  bya: "びゃ",
  byu: "びゅ",
  byo: "びょ",
  pya: "ぴゃ",
  pyu: "ぴゅ",
  pyo: "ぴょ",
  mya: "みゃ",
  myu: "みゅ",
  myo: "みょ",
  rya: "りゃ",
  ryu: "りゅ",
  ryo: "りょ",
  fa: "ふぁ",
  fi: "ふぃ",
  fe: "ふぇ",
  fo: "ふぉ",
  thi: "てぃ",
  dhi: "でぃ",
  xa: "ぁ",
  xi: "ぃ",
  xu: "ぅ",
  xe: "ぇ",
  xo: "ぉ",
  la: "ぁ",
  li: "ぃ",
  lu: "ぅ",
  le: "ぇ",
  lo: "ぉ",
  xya: "ゃ",
  xyu: "ゅ",
  xyo: "ょ",
  lya: "ゃ",
  lyu: "ゅ",
  lyo: "ょ",
  xtu: "っ",
  ltu: "っ",
};

const VOWEL_OR_Y = /[aiueoy]/;

/**
 * The hiragana of `input`, or null when it is not romaji. While a syllable
 * is still being typed (sett), its letters are left off (せっ), but a result
 * of fewer than two kana is null: `tab` is not た.
 */
export function romajiToHiragana(input: string): string | null {
  const s = input.toLowerCase();
  if (!/^[a-z'-]+$/.test(s)) return null;
  let out = "";
  let kana = 0;
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    const next = s[i + 1];
    if (c === "-") {
      out += "ー";
      kana++;
      i++;
      continue;
    }
    if (c === "'") {
      i++;
      continue;
    }
    if (c === "n" && (next === undefined || !VOWEL_OR_Y.test(next))) {
      // n before a consonant or at the end is ん (konnichiha: ん, then に);
      // so is nn there (honn), and n' (kan'i).
      const both = next === "n" &&
        (s[i + 2] === undefined || !VOWEL_OR_Y.test(s[i + 2]));
      out += "ん";
      kana++;
      i += both || next === "'" ? 2 : 1;
      continue;
    }
    if (next === c && !VOWEL_OR_Y.test(c)) {
      out += "っ";
      kana++;
      i++;
      continue;
    }
    const hit = [3, 2, 1]
      .map((n) => s.slice(i, i + n))
      .find((part) => Object.hasOwn(TABLE, part));
    if (hit !== undefined) {
      out += TABLE[hit];
      kana++;
      i += hit.length;
      continue;
    }
    // A syllable still being typed at the end: leave it off.
    if (s.length - i <= 2 && !/[aiueo]/.test(s.slice(i))) break;
    return null;
  }
  return kana >= 2 ? out : null;
}
