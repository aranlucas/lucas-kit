import { expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../tools/typecheck-pi.mjs", import.meta.url));

// A fake pnpm stands in for the compiler: it fails the one named project.
test.skipIf(process.platform === "win32").each([
  { failing: "tsconfig.json", status: 2 },
  { failing: "tsconfig.tools.json", status: 2 },
  { failing: "none", status: 0 },
])("checks both projects and exits $status when $failing fails", ({ failing, status }) => {
  const root = mkdtempSync(join(tmpdir(), "kit-typecheck-"));
  try {
    mkdirSync(join(root, "pi/dist"), { recursive: true });
    writeFileSync(join(root, "pi/dist/index.d.ts"), "");
    writeFileSync(
      join(root, "pnpm"),
      `#!/bin/sh\nfor project; do :; done\necho "checked \${project##*/}"\n[ "\${project##*/}" != "${failing}" ] || exit 2\n`,
    );
    chmodSync(join(root, "pnpm"), 0o755);

    const result = spawnSync(process.execPath, [entry], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${root}${delimiter}${process.env.PATH ?? ""}`,
        PI_PACKAGE_DIR: join(root, "pi"),
      },
    });

    expect(result.stdout).toContain("checked tsconfig.json\n");
    expect(result.stdout).toContain("checked tsconfig.tools.json\n");
    expect(result.status).toBe(status);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
