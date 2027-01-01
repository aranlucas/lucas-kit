import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";

import { ensureWorktree, planWorktree, settleWorktree } from "@/plugins/pstack/pi/worktree.ts";
import { audit } from "@/plugins/pstack/skills/poteto-mode/scripts/worktree-audit.mjs";
import { tempDir } from "@test/temp-dir.mjs";

let root = "";
let repo = "";

/** @param {string[]} args */
const git = (...args) =>
  execFileSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

beforeEach(() => {
  root = realpathSync.native(tempDir("worktree-safety-"));
  repo = join(root, "repo");
  mkdirSync(repo);
  git("init", "--initial-branch=main");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.invalid");
  git("commit", "--allow-empty", "-m", "base");
});

test("an untracked file keeps an agent's worktree when status.showUntrackedFiles=no hides it", () => {
  git("config", "status.showUntrackedFiles", "no");
  const worktree = planWorktree(repo, "hidden");
  ensureWorktree(worktree);
  const report = join(worktree.path, "report.md");
  writeFileSync(report, "findings\n");

  expect(settleWorktree(worktree)).toBe(true);
  expect(existsSync(report)).toBe(true);
});

test("a tag named like the branch does not hide its open PR from the audit", () => {
  const remote = join(root, "remote.git");
  git("init", "--bare", "--initial-branch=main", remote);
  git("remote", "add", "origin", remote);
  git("worktree", "add", "-b", "v1", join(root, "v1"));
  git("push", "origin", "main", "v1");
  git("tag", "v1");
  const transcripts = join(root, "transcripts");
  mkdirSync(transcripts);

  const pr = { number: 7, state: "OPEN", headRefName: "v1", headRefOid: git("rev-parse", "HEAD") };
  const table = audit({ repo, transcripts: [transcripts], gh: () => JSON.stringify([pr]) });
  const row = table.trimEnd().split("\n")[1].split("\t");
  expect([row[4], row[5], row[7]]).toEqual(["pushed", "#7/OPEN", "hold-open-pr"]);
});
