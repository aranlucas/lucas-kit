import { expect, test } from "vitest";
import { chmodSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { lastChats } from "@/plugins/pstack/skills/poteto-mode/scripts/worktree-audit.mjs";
import { tempDir } from "@test/temp-dir.mjs";

const transcriptRoot = () => tempDir("worktree-matcher-contract-");

test("keeps first-match insertion order while later roots update timestamps", () => {
  const early = transcriptRoot();
  const late = transcriptRoot();
  const earlyFile = join(early, "session.jsonl");
  const lateFile = join(late, "session.jsonl");
  writeFileSync(earlyFile, `${JSON.stringify({ cwd: "/wt/a", command: "cd /wt/b" })}\n`);
  writeFileSync(lateFile, `${JSON.stringify({ cwd: "/wt/a" })}\n`);
  utimesSync(earlyFile, 100, 100);
  utimesSync(lateFile, 200, 200);

  const spellings = new Map([
    ["/wt/b", ["/wt/b"]],
    ["/wt/a", ["/wt/a"]],
    ["/wt/missing", ["/wt/missing"]],
  ]);

  const before = [...spellings].map(([path, forms]) => [path, [...forms]]);

  expect([...lastChats([early, late], spellings)]).toEqual([
    ["/wt/b", 100],
    ["/wt/a", 200],
  ]);
  expect([...spellings]).toEqual(before);
});

test("a matching transcript at the zero timestamp does not become a latest chat", () => {
  const root = transcriptRoot();
  const file = join(root, "session.jsonl");
  writeFileSync(file, `${JSON.stringify({ cwd: "/wt/a" })}\n`);
  utimesSync(file, 0, 0);

  expect([...lastChats([root], new Map([["/wt/a", ["/wt/a"]]]))]).toEqual([]);
});

/** @param {readonly [name: string, cwd: string, mtimeSeconds: number][]} chats */
function chatRoot(chats) {
  const root = transcriptRoot();
  for (const [name, cwd, mtimeSeconds] of chats) {
    const file = join(root, name);
    writeFileSync(file, `${JSON.stringify({ cwd })}\n`);
    utimesSync(file, mtimeSeconds, mtimeSeconds);
  }

  return root;
}

// Catches a scan that settles a worktree on the first folder that names it.
test("a newer chat in a second folder wins over an older one in the first", () => {
  const older = chatRoot([["old.jsonl", "/wt/a", 100]]);
  const newer = chatRoot([["new.jsonl", "/wt/a", 200]]);
  const spellings = new Map([["/wt/a", ["/wt/a"]]]);

  expect([...lastChats([older, newer], spellings)]).toEqual([["/wt/a", 200]]);
  expect([...lastChats([newer, older], spellings)]).toEqual([["/wt/a", 200]]);
});

// Catches a scan that skips older files once any worktree, not every one, has a chat.
test("a worktree named only in the oldest file is found after another has a newer chat", () => {
  const busy = chatRoot([
    ["new.jsonl", "/wt/busy", 300],
    ["middle.jsonl", "/wt/busy", 200],
  ]);
  const quiet = chatRoot([["oldest.jsonl", "/wt/quiet", 100]]);
  const spellings = new Map([
    ["/wt/busy", ["/wt/busy"]],
    ["/wt/quiet", ["/wt/quiet"]],
  ]);

  expect([...lastChats([busy, quiet], spellings)]).toEqual([
    ["/wt/busy", 300],
    ["/wt/quiet", 100],
  ]);
});

// Catches a skip that hides a transcript the audit could not see into. Windows
// ignores chmod, and root reads the file anyway.
test.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
  "an unreadable transcript fails the scan even when it is older than every known chat",
  () => {
    const root = chatRoot([
      ["new.jsonl", "/wt/a", 200],
      ["old.jsonl", "/wt/a", 100],
    ]);
    chmodSync(join(root, "old.jsonl"), 0o000);

    expect(() => lastChats([root], new Map([["/wt/a", ["/wt/a"]]]))).toThrow(/EACCES/);
  },
);
