#!/usr/bin/env node
/* oxlint-disable no-control-regex, no-await-in-loop, no-unmodified-loop-condition -- escape sequences and a polling loop are the point of this driver */
/**
 * Drive one interactive Copilot CLI turn in a pseudo-terminal.
 *
 * Usage: copilot-tui.mjs <workdir> <message> [copilot args...]
 *
 * Starts `copilot` in <workdir> on a pty, answers the terminal queries its TUI
 * sends, trusts the folder and declines the app install offer if asked, types
 * <message> once the prompt is up, and waits until the session's events.jsonl
 * records the end of that turn. It accepts a pending ask_user prompt with Enter,
 * then stops the CLI. Prints the events.jsonl path. A permission request stops
 * the CLI unanswered, and it or a turn that never ends exits 1.
 * COPILOT_HOME must be set; the caller isolates it.
 *
 * Node has no pty in its standard library, so the CLI runs under the system
 * `script` utility (BSD/macOS and util-linux), which allocates the pty.
 */
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const TIMEOUT = Number(process.env.TUI_TIMEOUT ?? "240") * 1000;
const SETTLE = Number(process.env.TUI_SETTLE ?? "6") * 1000;

const ANSI =
  /\u001B\[[0-9;?<>=$]*[A-Za-z]|\u001B\][^\u0007\u001B]*(?:\u0007|\u001B\\)|\u001BP[^\u001B]*\u001B\\/g;

/** @type {[RegExp, (m: RegExpMatchArray) => string][]} */
const REPLIES = [
  [/\u001B\[\?(\d+)\$p/g, (m) => `\u001B[?${m[1] ?? ""};2$y`],
  [/\u001B\[\?u/g, () => "\u001B[?0u"],
  [/\u001B\]10;\?(?:\u0007|\u001B\\)/g, () => "\u001B]10;rgb:cccc/cccc/cccc\u001B\\"],
  [/\u001B\]11;\?(?:\u0007|\u001B\\)/g, () => "\u001B]11;rgb:1111/1111/1111\u001B\\"],
  [
    /\u001B\]4;(\d+);\?(?:\u0007|\u001B\\)/g,
    (m) => `\u001B]4;${m[1] ?? ""};rgb:8080/8080/8080\u001B\\`,
  ],
  [/\u001B\[>0?q/g, () => "\u001BP>|xterm(1)\u001B\\"],
  [/\u001B\[\?996n/g, () => "\u001B[?997;1n"],
  [/\u001B\[0?c/g, () => "\u001B[?62;22c"],
  [/\u001B\[6n/g, () => "\u001B[1;1R"],
];

/** @param {...unknown} parts */
function debug(...parts) {
  if (process.env.TUI_DEBUG) {
    process.stderr.write(`tui ${(Date.now() / 1000).toFixed(1)}: ${parts.join(" ")}\n`);
  }
}

/**
 * @param {string} state
 * @param {Set<string>} before
 * @returns {string[]}
 */
function eventsOf(state, before) {
  if (!existsSync(state)) return [];
  return readdirSync(state)
    .filter((d) => !before.has(d) && !d.startsWith("."))
    .map((d) => join(state, d, "events.jsonl"))
    .filter((p) => existsSync(p));
}

/** @typedef {{ type?: string, data?: unknown }} SessionEvent */

/**
 * @param {string} path
 * @returns {SessionEvent[]}
 */
function readEvents(path) {
  try {
    return readFileSync(path, "utf8")
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => /** @type {SessionEvent} */ (JSON.parse(line)));
  } catch {
    return [];
  }
}

/** @param {string} s */
const shellQuote = (s) => `'${s.replaceAll("'", `'\\''`)}'`;

/**
 * @param {string} workdir
 * @param {string[]} args
 */
function spawnOnPty(workdir, args) {
  // Window size matches the Python driver's 50x160.
  const inner = `stty rows 50 cols 160 2>/dev/null; exec copilot ${args.map(shellQuote).join(" ")}`;
  // `script` calls tcgetattr on its stdin, which fails on the socket Node
  // hands a child, so a `cat` in front gives it an ordinary pipe.
  const script =
    process.platform === "darwin"
      ? `script -q /dev/null sh -c ${shellQuote(inner)}`
      : `script -qefc ${shellQuote(inner)} /dev/null`;
  return spawn("sh", ["-c", `cat | ${script}`], {
    cwd: workdir,
    stdio: ["pipe", "pipe", "pipe"],
    detached: true,
  });
}

async function main() {
  const [workdir, message, ...args] = process.argv.slice(2);
  if (workdir === undefined || message === undefined) {
    process.stderr.write("usage: copilot-tui.mjs <workdir> <message> [copilot args...]\n");
    process.exit(2);
  }
  const state = join(process.env.COPILOT_HOME ?? "", "session-state");
  if (!process.env.COPILOT_HOME) {
    process.stderr.write("COPILOT_HOME must be set\n");
    process.exit(2);
  }
  const before = new Set(existsSync(state) ? readdirSync(state) : []);
  const resumeArg = args.find((a) => a.startsWith("--resume="));
  const resume = resumeArg ? resumeArg.split("=").slice(1).join("=") : null;

  const child = spawnOnPty(workdir, args);
  const write = (s) => {
    if (!child.stdin.destroyed) child.stdin.write(s);
  };
  child.stdin.on("error", () => {});
  child.stderr.on("data", () => {});

  const start = Date.now();
  let lastOutput = start;
  let typed = 0;
  let enters = 0;
  let trusted = false;
  let declined = false;
  let dialogAt = 0;
  let promptAt = null;
  let path = null;
  const answered = new Set();
  let refused = null;
  let ended = false;
  let prior = 0;
  let buf = "";
  let exited = false;
  child.on("close", () => {
    exited = true;
  });

  child.stdout.on("data", (/** @type {Buffer} */ data) => {
    const chunk = data.toString("latin1");
    lastOutput = Date.now();
    if (process.env.TUI_LOG) appendFileSync(process.env.TUI_LOG, data);
    buf = (buf + chunk).slice(-16384);
    for (const [pattern, reply] of REPLIES) {
      for (const m of chunk.matchAll(pattern)) write(reply(m));
    }
  });

  while (Date.now() - start < TIMEOUT && !exited) {
    await sleep(500);
    const screen = buf.replaceAll(ANSI, "");
    if (!trusted && screen.includes("trust the files in this folder")) {
      await sleep(500);
      write("\r");
      trusted = true;
      dialogAt = Date.now();
      debug("trusted folder");
      continue;
    }
    // A fresh home offers to install the Copilot app; Enter would accept.
    if (!declined && screen.includes("Install it now?")) {
      await sleep(500);
      write("n");
      declined = true;
      dialogAt = Date.now();
      debug("declined the app install offer");
      continue;
    }
    if (promptAt === null && screen.includes("? help")) {
      promptAt = Date.now();
      debug("prompt up");
    }
    // The footer is not redrawn after a dialog closes, so wait from the
    // later of the first prompt and the last dialog.
    if (!typed && promptAt && Date.now() - Math.max(promptAt, dialogAt) > SETTLE) {
      write(message);
      await sleep(500);
      write("\r");
      typed = Date.now();
      debug("typed message");
    }
    if (!typed) continue;
    if (path === null) {
      if (resume) {
        path = join(state, resume, "events.jsonl");
        prior = readEvents(path).filter((e) => e.type === "user.message").length;
      } else {
        path = eventsOf(state, before)[0] ?? null;
      }
    }
    const events = path ? readEvents(path) : [];
    const users = events.flatMap((e, i) => (e.type === "user.message" ? [i] : []));
    if (users.length <= prior) {
      // An Enter that lands while the TUI is still loading is dropped.
      if (Date.now() - typed > 15000 && enters < 4) {
        write("\r");
        enters += 1;
        typed = Date.now();
        debug("pressed Enter again");
      }
      continue;
    }
    const tail = events.slice(users[prior]);
    for (const e of tail) {
      const kind = e.type ?? "";
      const key = JSON.stringify(e.data ?? {}).slice(0, 200);
      // Enter would pick allow and run the tool as the user.
      if (kind === "permission.requested") {
        refused = key;
        break;
      }
      if (
        (kind === "user_input.requested" || kind === "elicitation.requested") &&
        !answered.has(key)
      ) {
        answered.add(key);
        write("\r");
      }
    }
    if (refused) {
      debug("permission requested");
      break;
    }
    const ends = tail.filter((e) => e.type === "assistant.turn_end");
    const starts = tail.filter((e) => e.type === "assistant.turn_start");
    if (ends.length && ends.length === starts.length && Date.now() - lastOutput > 4000) {
      ended = true;
      debug("turn ended");
      break;
    }
  }

  debug("stopping");
  if (!exited) {
    const signalGroup = (/** @type {NodeJS.Signals} */ sig) => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, sig);
      } catch {
        // already gone
      }
    };
    signalGroup("SIGTERM");
    const deadline = Date.now() + 10000;
    while (!exited && Date.now() < deadline) await sleep(100);
    if (!exited) signalGroup("SIGKILL");
  }

  if (path === null || !existsSync(path)) {
    process.stderr.write(
      `no session events found; screen tail: ${buf.replaceAll(ANSI, "").slice(-800)}\n`,
    );
    process.exit(1);
  }
  if (refused) {
    process.stderr.write(`stopped at a permission request, unanswered: ${refused} (${path})\n`);
    process.exit(1);
  }
  if (!ended) {
    process.stderr.write(`the turn did not end (${path})\n`);
    process.exit(1);
  }
  console.log(path);
  process.exit(0);
}

await main();
