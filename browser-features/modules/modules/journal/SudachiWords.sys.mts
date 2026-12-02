// SPDX-License-Identifier: MPL-2.0

/**
 * SudachiWords — one resident `sudachi` (sudachi.rs) process that makes the
 * words of titles and of search text. DRAFT.
 *
 * The protocol is hosigraph's example/hosi-mikke:
 *
 *   → <one text, on one line>\n
 *   ← <surface>\t<part of speech>\t<normal form>\t…   (one line per word)
 *   ← EOS                                             (after each line)
 *
 * started as `sudachi -l <system.dic> -m A -a --split-sentences no`.
 * One request at a time. If the process dies, that request fails and the next
 * one starts a new process. Nothing here knows about hosigraph.
 */

import {
  linesOfText,
  type SplitMode,
  WORD_RULES_VERSION,
  wordsOfAnalysis,
} from "../../common/journal/words.ts";

interface PipeIn {
  write(data: string): Promise<number>;
  close(): Promise<void>;
}
interface PipeOut {
  readString(): Promise<string>;
}
interface Proc {
  stdin: PipeIn;
  stdout: PipeOut;
  stderr: PipeOut;
  wait(): Promise<{ exitCode: number }>;
  kill(timeoutMs?: number): Promise<{ exitCode: number }>;
}

const { Subprocess } = ChromeUtils.importESModule(
  "resource://gre/modules/Subprocess.sys.mjs",
) as {
  Subprocess: {
    call(o: {
      command: string;
      arguments: string[];
      stdin: "pipe";
      stdout: "pipe";
      stderr: "pipe";
    }): Promise<Proc>;
  };
};

const LOG = "[SudachiWords]";

export type SudachiPaths = { exe: string; dict: string };

/** `<GreD>/sudachi/sudachi[.exe]` and `<GreD>/sudachi/system.dic`. */
export function installedSudachi(): SudachiPaths | null {
  try {
    const base = Services.dirsvc.get("GreD", Ci.nsIFile);
    base.append("sudachi");
    const exe = base.clone();
    exe.append(Services.appinfo.OS === "WINNT" ? "sudachi.exe" : "sudachi");
    const dict = base.clone();
    dict.append("system.dic");
    if (!exe.exists() || !dict.exists()) return null;
    return { exe: exe.path, dict: dict.path };
  } catch {
    return null;
  }
}

class Live {
  #proc: Proc;
  #buffer = "";
  #docs: string[][] = [];
  #current: string[] = [];
  #waiters: (() => void)[] = [];
  #dead = false;

  constructor(proc: Proc) {
    this.#proc = proc;
    void this.#read();
    void (async () => {
      for (;;) {
        const t = await proc.stderr.readString();
        if (!t) return;
        console.warn(LOG, t.trimEnd());
      }
    })();
  }

  get dead(): boolean {
    return this.#dead;
  }

  async #read(): Promise<void> {
    for (;;) {
      const chunk = await this.#proc.stdout.readString();
      if (!chunk) break;
      this.#buffer += chunk;
      const lines = this.#buffer.split("\n");
      this.#buffer = lines.pop() ?? "";
      for (const raw of lines) {
        const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
        if (line === "EOS") {
          this.#docs.push(this.#current);
          this.#current = [];
        } else {
          this.#current.push(line);
        }
      }
      for (const w of this.#waiters.splice(0)) w();
    }
    this.#dead = true;
    for (const w of this.#waiters.splice(0)) w();
  }

  /** Sends the lines and waits for one EOS-terminated document for each. */
  async exchange(lines: string[], timeoutMs: number): Promise<string[][]> {
    this.#docs = [];
    await this.#proc.stdin.write(lines.map((l) => `${l}\n`).join(""));
    const deadline = Date.now() + timeoutMs;
    while (this.#docs.length < lines.length) {
      if (this.#dead) throw new Error("sudachi exited");
      if (Date.now() > deadline) {
        throw new Error("sudachi did not answer in time");
      }
      await new Promise<void>((resolve) => this.#waiters.push(resolve));
    }
    return this.#docs.splice(0, lines.length);
  }

  async stop(): Promise<void> {
    try {
      await this.#proc.stdin.close();
    } catch {
      // already closed
    }
    void this.#proc.kill(5000);
  }
}

export class SudachiWords {
  #paths: SudachiPaths;
  #mode: SplitMode;
  #live: Live | null = null;
  #chain: Promise<unknown> = Promise.resolve();

  constructor(paths: SudachiPaths, mode: SplitMode = "A") {
    this.#paths = paths;
    this.#mode = mode;
  }

  /**
   * Which words this makes. Kept in the journal beside the words: when it
   * changes (another dictionary, another mode, new rules), the words of old
   * visits are stale and are made again.
   */
  async mark(): Promise<string> {
    const info = await IOUtils.stat(this.#paths.dict);
    const head = await IOUtils.read(this.#paths.dict, { maxBytes: 4096 });
    const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(head));
    const hex = [...new Uint8Array(digest)].slice(0, 8)
      .map((b) => b.toString(16).padStart(2, "0")).join("");
    return `floorp-sudachi/${WORD_RULES_VERSION}:${this.#mode}:${info.size}:${hex}`;
  }

  /** The words of each text, in the order given. */
  words(texts: string[]): Promise<string[][]> {
    const run = this.#chain.then(() => this.#words(texts));
    this.#chain = run.catch(() => undefined);
    return run;
  }

  async #words(texts: string[]): Promise<string[][]> {
    if (texts.length === 0) return [];
    const pieces = texts.map(linesOfText);
    const flat = pieces.flat();
    const live = await this.#ensure();
    let docs: string[][];
    try {
      docs = await live.exchange(flat, 60_000 + flat.length);
    } catch (e) {
      this.#live = null;
      void live.stop();
      throw e;
    }
    const out: string[][] = [];
    let i = 0;
    for (const p of pieces) {
      out.push(docs.slice(i, i + p.length).flatMap(wordsOfAnalysis));
      i += p.length;
    }
    return out;
  }

  async #ensure(): Promise<Live> {
    if (this.#live && !this.#live.dead) return this.#live;
    const proc = await Subprocess.call({
      command: this.#paths.exe,
      arguments: [
        "-l",
        this.#paths.dict,
        "-m",
        this.#mode,
        "-a",
        "--split-sentences",
        "no",
      ],
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    const live = new Live(proc);
    // One word, to find out now whether the dictionary can be read.
    const [hello] = await live.exchange(["東京"], 60_000);
    if (!hello || wordsOfAnalysis(hello).length === 0) {
      void live.stop();
      throw new Error("sudachi: an unexpected first answer");
    }
    this.#live = live;
    return live;
  }

  async stop(): Promise<void> {
    const live = this.#live;
    this.#live = null;
    if (live) await live.stop();
  }
}
