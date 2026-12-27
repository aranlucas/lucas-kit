import { describe, expect, test } from "vitest";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { runPnpm } from "@/tools/pnpm.mjs";
import { tempDir } from "@test/temp-dir.mjs";

/**
 * An environment whose only pnpm is the given script, if any.
 * @param {string} [script]
 */
function pnpmEnv(script) {
  const directory = tempDir("kit-pnpm-");
  if (script !== undefined) {
    writeFileSync(join(directory, "pnpm"), script);
    chmodSync(join(directory, "pnpm"), 0o755);
  }
  return { PATH: `${directory}:/usr/bin:/bin` };
}

describe.skipIf(process.platform === "win32")("runPnpm", () => {
  // macOS reports ENOEXEC here. Linux's execvp may run the script itself.
  test("runs a shebang-less pnpm with its arguments intact", () => {
    const result = runPnpm(["pack", "a b", "$HOME;'"], {
      env: pnpmEnv(`printf '<%s>' "$@"\nexit 3\n`),
    });
    expect(result.error).toBeUndefined();
    expect(result.stdout).toBe("<pack><a b><$HOME;'>");
    expect(result.status).toBe(3);
  });

  test("reports a missing pnpm instead of retrying it through a shell", () => {
    const result = runPnpm(["--version"], { env: pnpmEnv() });
    expect(result.error).toMatchObject({ code: "ENOENT" });
    expect(result.status).toBeNull();
  });
});
