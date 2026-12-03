// SPDX-License-Identifier: MPL-2.0

/**
 * TitleReadings — how tab titles read, in hiragana, for the command palette:
 * typing せってい (or settei) finds a tab named 設定. Made by the shared
 * Sudachi (SudachiWords), kept in memory only, and only for titles with
 * Japanese in them: a browser without such titles never starts Sudachi.
 * Not part of the journal; it lives here beside the Sudachi it uses.
 */

import { sharedSudachi } from "./SudachiWords.sys.mts";

const LOG = "[TitleReadings]";
/** The most titles remembered; the oldest go first. */
const MAX_TITLES = 2000;
/** The most titles sent in one request. */
const MAX_BATCH = 300;

const JAPANESE = /[぀-ヿ㐀-鿿豈-﫿]/;

class Readings {
  #cache = new Map<string, string>();
  #pending = new Set<string>();

  /** Whether readings can be made at all (Sudachi is installed). */
  get available(): boolean {
    return sharedSudachi() !== null;
  }

  /** The reading of a title already made, or undefined. */
  peek(title: string): string | undefined {
    return this.#cache.get(title);
  }

  /**
   * Makes the readings of the titles that have none yet. Resolves when they
   * are in (or could not be made); never rejects.
   */
  async prepare(titles: string[]): Promise<void> {
    const sudachi = sharedSudachi();
    if (!sudachi) return;
    const todo = [
      ...new Set(
        titles.filter((t) =>
          JAPANESE.test(t) && !this.#cache.has(t) && !this.#pending.has(t)
        ),
      ),
    ].slice(0, MAX_BATCH);
    if (todo.length === 0) return;
    for (const t of todo) this.#pending.add(t);
    try {
      const readings = await sudachi.readings(todo);
      todo.forEach((t, i) => this.#cache.set(t, readings[i] ?? ""));
      for (const old of this.#cache.keys()) {
        if (this.#cache.size <= MAX_TITLES) break;
        this.#cache.delete(old);
      }
    } catch (e) {
      console.error(LOG, e);
    } finally {
      for (const t of todo) this.#pending.delete(t);
    }
  }
}

export const TitleReadings = new Readings();
