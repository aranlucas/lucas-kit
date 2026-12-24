// Typechecks the Pi extension under strict against an installed Pi package:
// its API types, its typebox, and its @types/node, which are what the
// extension runs with inside Pi. CI installs a pinned version under the
// global npm root, so the check costs no devDependency and leaves pnpm-lock.yaml
// alone. The same pinned compiler then checks the release and packaging tools
// listed in tsconfig.tools.json.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { findPiPackage, piCompilerPaths } from "./pi-package.mjs";

const repo = join(import.meta.dirname, "..");
const piDir = findPiPackage();
if (!piDir || !existsSync(join(piDir, "dist", "index.d.ts"))) {
  console.error(
    `No Pi package at ${piDir ?? "the global npm or bun root"}. Install one with npm install -g @earendil-works/pi-coding-agent, or set PI_PACKAGE_DIR.`,
  );
  process.exit(2);
}

const config = {
  compilerOptions: {
    target: "es2022",
    lib: ["es2023", "esnext.promise"],
    module: "esnext",
    moduleResolution: "bundler",
    allowImportingTsExtensions: true,
    erasableSyntaxOnly: true,
    noEmit: true,
    strict: true,
    skipLibCheck: true,
    types: ["node"],
    ...piCompilerPaths(piDir),
  },
  include: [join(repo, "plugins", "pstack", "pi", "*.ts")],
};
const dir = mkdtempSync(join(tmpdir(), "pstack-pi-typecheck-"));
try {
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(config, null, 2));
  const projects = [
    { label: `plugins/pstack/pi against ${piDir}`, project: join(dir, "tsconfig.json") },
    { label: "release and packaging tools", project: join(repo, "tsconfig.tools.json") },
  ];
  for (const { label, project } of projects) {
    console.log(`typechecking ${label}`);
    const tsc = spawnSync("pnpm", ["--package=typescript@7.1.2", "dlx", "tsc", "-p", project], {
      cwd: dir,
      stdio: "inherit",
    });
    if (tsc.error) console.error(`could not run pnpm: ${tsc.error.message}`);
    // Run both projects even if the first fails, so one run reports everything.
    if (tsc.status !== 0) process.exitCode = tsc.status ?? 1;
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
