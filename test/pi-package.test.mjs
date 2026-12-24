// The compiler options the Pi typecheck derives from where Pi is installed.
import { expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, relative, resolve } from "node:path";

import { piCompilerPaths, piDependency } from "@/tools/pi-package.mjs";

const DEP_FILES = [
  "@types/node/index.d.ts",
  "@earendil-works/pi-ai/dist/index.d.ts",
  "@earendil-works/pi-agent-core/dist/index.d.ts",
  "typebox/build/index.d.mts",
  "typebox/build/value/index.d.mts",
];

/** @type {Array<[string, (piDir: string) => string]>} */
const layouts = [
  ["npm's nested layout", (piDir) => join(piDir, "node_modules")],
  ["bun's flat global layout", (piDir) => join(piDir, "..", "..")],
];

test.each(layouts)("every file the typecheck names exists under %s", (_, depRoot) => {
  const root = mkdtempSync(join(tmpdir(), "pstack-pi-package-"));
  try {
    const piDir = join(root, "node_modules", "@earendil-works", "pi-coding-agent");
    for (const file of [
      join(piDir, "dist/index.d.ts"),
      ...DEP_FILES.map((dep) => join(depRoot(piDir), dep)),
    ]) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, "");
    }

    const { typeRoots, paths } = piCompilerPaths(piDir);
    expect(piCompilerPaths(relative(process.cwd(), piDir))).toEqual({ typeRoots, paths });
    expect(paths["@earendil-works/pi-coding-agent"]).toEqual([join(piDir, "dist/index.d.ts")]);
    expect(typeRoots.map((dir) => existsSync(join(dir, "node", "index.d.ts")))).toEqual([true]);
    const named = Object.values(paths)
      .flat()
      .map((target) => target.replace("*", "value"));
    expect(named.filter((file) => !existsSync(file))).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("piDependency picks the copy nested under Pi over one beside it, as Node does", () => {
  const root = mkdtempSync(join(tmpdir(), "pstack-pi-package-"));
  try {
    const piDir = join(root, "node_modules", "@earendil-works", "pi-coding-agent");
    const nested = join(piDir, "node_modules", "@earendil-works", "pi-ai");
    mkdirSync(nested, { recursive: true });
    mkdirSync(join(root, "node_modules", "@earendil-works", "pi-ai"), { recursive: true });

    expect(piDependency(piDir, "@earendil-works/pi-ai")).toBe(nested);
    expect(piDependency(piDir, "typebox")).toBeNull();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const PI = join("@earendil-works", "pi-coding-agent");

test("piDependency follows pnpm's package symlink to its dependency directory", () => {
  const root = mkdtempSync(join(tmpdir(), "pstack-pi-pnpm-"));
  try {
    const modules = join(root, "node_modules", ".pnpm", "pi@1.1.0", "node_modules");
    const actual = join(modules, PI);
    const dependency = join(modules, "@earendil-works", "pi-ai");
    const linked = join(root, "node_modules", PI);
    mkdirSync(actual, { recursive: true });
    mkdirSync(dependency, { recursive: true });
    mkdirSync(dirname(linked), { recursive: true });
    symlinkSync(actual, linked, "junction");
    expect(piDependency(linked, "@earendil-works/pi-ai")).not.toBeNull();
    expect(existsSync(piDependency(linked, "@earendil-works/pi-ai"))).toBe(true);
    expect(piDependency(linked, "missing-package")).toBeNull();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const PI_PACKAGE_MODULE = resolve(import.meta.dirname, "../tools/pi-package.mjs");

// Run package discovery in a fresh process with HOME, npm, brew, and legacy
// runtime install variables pointed into a temp dir. Only the fake tree can match.
/**
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 * @param {string} globalDir
 */
function findPiUnder(root, env, globalDir) {
  const piDir = join(globalDir, PI);
  mkdirSync(piDir, { recursive: true });
  writeFileSync(join(piDir, "package.json"), "{}");
  const bin = join(root, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "brew"), `#!/bin/sh\necho ${JSON.stringify(join(root, "brew"))}\n`, {
    mode: 0o755,
  });
  const childEnv = {
    ...process.env,
    PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`,
    HOME: join(root, "home"),
    npm_config_prefix: join(root, "npm"),
    ...env,
  };
  for (const key of ["PI_PACKAGE_DIR", "BUN_INSTALL", "BUN_INSTALL_GLOBAL_DIR", "XDG_CACHE_HOME"])
    if (!(key in env)) delete childEnv[key];
  const run = spawnSync(
    process.execPath,
    [
      "-e",
      `import(${JSON.stringify(PI_PACKAGE_MODULE)}).then((m) => console.log(m.findPiPackage()))`,
    ],
    { env: childEnv, encoding: "utf8" },
  );
  return { found: run.stdout.trim(), piDir };
}

/** @type {Array<[string, (root: string) => NodeJS.ProcessEnv, (root: string) => string]>} */
const bunInstalls = [
  [
    "BUN_INSTALL",
    (root) => ({ BUN_INSTALL: join(root, "bun") }),
    (root) => join(root, "bun", "install", "global", "node_modules"),
  ],
  [
    "BUN_INSTALL_GLOBAL_DIR",
    (root) => ({ BUN_INSTALL_GLOBAL_DIR: join(root, "gd") }),
    (root) => join(root, "gd", "node_modules"),
  ],
  [
    "XDG_CACHE_HOME",
    (root) => ({ XDG_CACHE_HOME: join(root, "xdg") }),
    (root) => join(root, "xdg", ".bun", "install", "global", "node_modules"),
  ],
];

test.each(bunInstalls)(
  "findPiPackage finds a Pi that bun add -g put under %s",
  (_, env, globalDir) => {
    const root = mkdtempSync(join(tmpdir(), "pstack-pi-package-"));
    try {
      const { found, piDir } = findPiUnder(root, env(root), globalDir(root));
      expect(found).toBe(piDir);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);

test.skipIf(process.platform === "win32")(
  "findPiPackage finds a Pi that brew install put under the Homebrew prefix",
  () => {
    const root = mkdtempSync(join(tmpdir(), "pstack-pi-package-"));
    try {
      const { found, piDir } = findPiUnder(
        root,
        {},
        join(root, "brew", "opt", "pi-coding-agent", "libexec", "lib", "node_modules"),
      );
      expect(found).toBe(piDir);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);

test("findPiPackage still finds a Pi under HOME's default bun directory", () => {
  const root = mkdtempSync(join(tmpdir(), "pstack-pi-package-"));
  try {
    const { found, piDir } = findPiUnder(
      root,
      {},
      join(root, "home", ".bun", "install", "global", "node_modules"),
    );
    expect(found).toBe(piDir);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
