import { describe, expect, test } from "vitest";
import { spawnSync } from "node:child_process";

import { isExcluded, syncComponent } from "@/tools/sync.mjs";
import { tempTree } from "@test/temp-dir.mjs";

/** @param {Record<string, string>} files */
const tree = (files) => tempTree("sync-contracts-", files);

// Isolate builtin fault injection from the test runner and the real git tests.
/** @param {string} source */
function probe(source) {
  const scratch = tree({});
  const script = `
    import childProcess from "node:child_process";
    import { existsSync, readdirSync } from "node:fs";
    import { dirname } from "node:path";
    import { syncBuiltinESMExports } from "node:module";
    const calls = [];
    let failure;
    childProcess.execFileSync = (file, args, options) => {
      calls.push({ file, args, options });
      throw failure;
    };
    syncBuiltinESMExports();
    const { mergeFile } = await import(${JSON.stringify(new URL("../tools/sync.mjs", import.meta.url).href)});
    ${source}
  `;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
    env: { ...process.env, TMPDIR: scratch },
  });
  expect(result.stderr).toBe("");
  expect(result.status).toBe(0);
  return result.stdout.trim();
}

describe("sync subprocess contracts", () => {
  test.each([1, 127])("preserves the byte result, hunk count and cleanup for exit %s", (status) => {
    expect(
      probe(`
      const bytes = Buffer.from("<<<<<<< local\\nport\\n=======\\nupstream\\n>>>>>>> upstream\\n");
      failure = { status: ${status}, stdout: bytes };
      const result = mergeFile(Buffer.from("ours"), Buffer.from("base"), Buffer.from("theirs"));
      const call = calls[0];
      const scratch = dirname(call.args.at(-1));
      console.log(JSON.stringify({
        clean: result.clean, hunks: result.hunks, sameBytes: result.buffer === bytes,
        scratchRemoved: !existsSync(scratch),
      }));
    `),
    ).toBe(
      JSON.stringify({
        clean: false,
        hunks: status,
        sameBytes: true,
        scratchRemoved: true,
      }),
    );
  });

  test.each([0, -1, 128, 129, 255, null])(
    "rethrows the original error for non-conflict exit %s",
    (status) => {
      expect(
        probe(`
      failure = { status: ${JSON.stringify(status)}, stdout: Buffer.from("<<<<<<< local") };
      let caught;
      try { mergeFile(Buffer.alloc(0), Buffer.alloc(0), Buffer.alloc(0)); } catch (error) { caught = error; }
      console.log(JSON.stringify({ same: caught === failure, scratch: readdirSync(process.env.TMPDIR) }));
    `),
      ).toBe('{"same":true,"scratch":[]}');
    },
  );

  test("keeps the thrown value as cause when a conflict exit prints no markers", () => {
    expect(
      probe(`
      failure = { status: 7, stdout: Buffer.from("no markers") };
      let caught;
      try { mergeFile(Buffer.alloc(0), Buffer.alloc(0), Buffer.alloc(0)); } catch (error) { caught = error; }
      console.log(JSON.stringify({ message: caught.message, cause: caught.cause === failure, scratch: readdirSync(process.env.TMPDIR) }));
    `),
    ).toBe(
      JSON.stringify({
        message: "git merge-file reported conflicts (exit 7) but printed no markers",
        cause: true,
        scratch: [],
      }),
    );
  });
});

describe("sync text and lazy-file contracts", () => {
  test("exclusions match exact paths and directory boundaries with the same trailing-slash handling", () => {
    for (const excluded of ["docs", "docs/"]) {
      expect(isExcluded("docs", [excluded])).toBe(true);
      expect(isExcluded("docs/a.md", [excluded])).toBe(true);
      expect(isExcluded("docs-other/a.md", [excluded])).toBe(false);
    }
  });

  test("keeps equal-sized forks in path discovery order and reports larger forks first", () => {
    const base = { "a.md": "base\n", "b.md": "base\n", "z.md": "base\n" };
    const local = { "a.md": "base\na\n", "b.md": "base\nb\n", "z.md": "base\nz\nz\n" };
    const report = syncComponent({
      oldDir: tree(base),
      newDir: tree(base),
      localDir: tree(local),
      rules: [],
      dryRun: true,
    });
    expect(report.forked).toEqual([
      { rel: "z.md", changed: 2 },
      { rel: "a.md", changed: 1 },
      { rel: "b.md", changed: 1 },
    ]);
  });
});
