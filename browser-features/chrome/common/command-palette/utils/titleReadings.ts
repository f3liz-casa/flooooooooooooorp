// SPDX-License-Identifier: MPL-2.0

/**
 * Readings of tab titles (TitleReadings, made by Sudachi when it is
 * installed): せってい finds a tab named 設定. Without Sudachi there are no
 * readings, and tabs are found by their title and address as before.
 */

import type { TitleReadingsService } from "../types.ts";

let service: TitleReadingsService | null | undefined;

function readings(): TitleReadingsService | null {
  if (service === undefined) {
    try {
      service = (ChromeUtils.importESModule(
        "resource://noraneko/modules/journal/TitleReadings.sys.mjs",
      ) as { TitleReadings: TitleReadingsService }).TitleReadings;
    } catch (e) {
      console.error("[CommandPalette] title readings", e);
      service = null;
    }
  }
  return service;
}

/** The reading of a title as a keyword list: empty until it is made. */
export function titleReadingKeywords(title: string): string[] {
  const reading = readings()?.peek(title);
  return reading ? [reading] : [];
}

/** Makes the readings of this window's tab titles. Never rejects. */
export function prepareTabReadings(win: Window): Promise<void> {
  const service = readings();
  const tabs = (win as Window & { gBrowser?: { tabs: XULElement[] } })
    .gBrowser?.tabs;
  if (!service || !tabs) return Promise.resolve();
  const titles = tabs
    .map((tab) => tab.getAttribute("label") ?? "")
    .filter((title) => title !== "");
  return service.prepare(titles);
}
