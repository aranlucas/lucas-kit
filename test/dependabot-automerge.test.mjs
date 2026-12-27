import { parse as parseYaml } from "yaml";
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";

const workflow = parseYaml(
  readFileSync(new URL("../.github/workflows/dependabot-automerge.yml", import.meta.url), "utf8"),
);
const { script } = workflow.jobs.merge.steps[0].with;
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const run = new AsyncFunction("context", "github", "core", script);

const bot = "dependabot[bot]";
const head = "a".repeat(40);

// Runs the workflow's own script against synthetic GitHub responses and reports
// whether it asked GitHub to merge.
async function merges(commits) {
  const repo = { owner: "o", repo: "r" };
  const pr = {
    number: 7,
    state: "open",
    draft: false,
    user: { login: bot },
    base: { ref: "main" },
    head: { sha: head, repo: { full_name: "o/r" } },
    commits: commits.length,
  };
  const calls = [];
  const github = {
    rest: {
      pulls: {
        list: async () => ({ data: [pr] }),
        get: async () => ({ data: pr }),
        listCommits: async () => ({ data: commits }),
        merge: async (args) => {
          calls.push(args);
          return { data: { merged: true } };
        },
      },
      actions: {
        listWorkflowRuns: async () => ({
          data: {
            workflow_runs: [
              {
                head_sha: head,
                head_repository: { full_name: "o/r" },
                status: "completed",
                conclusion: "success",
              },
            ],
          },
        }),
      },
    },
  };
  const core = {
    info() {},
    setFailed(message) {
      throw new Error(message);
    },
  };
  const context = {
    repo,
    payload: {
      workflow_run: {
        event: "pull_request",
        conclusion: "success",
        actor: { login: bot },
        head_repository: { full_name: "o/r" },
        head_branch: "dependabot/npm/x",
        head_sha: head,
      },
    },
  };
  await run(context, github, core);
  return calls;
}

const commit = (committer, verified, sha = head, author = bot) => ({
  sha,
  author: { login: author },
  committer: { login: committer },
  commit: { verification: { verified } },
});

describe("Dependabot auto-merge commit check", () => {
  test("merges a genuine Dependabot commit that GitHub records as committed by web-flow with a verified signature", async () => {
    expect(await merges([commit("web-flow", true)])).toEqual([
      { owner: "o", repo: "r", pull_number: 7, sha: head, merge_method: "squash" },
    ]);
  });

  test("merges a commit the bot both authored and committed", async () => {
    expect(await merges([commit(bot, false)])).toHaveLength(1);
  });

  test.each([
    ["an unverified web-flow committer", [commit("web-flow", false)]],
    ["a human committer", [commit("someone", true)]],
    [
      "a human author behind a verified web-flow committer",
      [commit("web-flow", true, head, "someone")],
    ],
    [
      "a human commit added below a Dependabot commit",
      [commit("someone", true, "b".repeat(40)), commit("web-flow", true)],
    ],
  ])("does not merge %s", async (_what, commits) => {
    expect(await merges(commits)).toEqual([]);
  });
});
