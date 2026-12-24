// The installed @earendil-works/pi-coding-agent package: PI_PACKAGE_DIR when
// set, otherwise the first global install under npm's root, Homebrew's, or
// bun's, or null.
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

// Where `bun add -g` puts node_modules: bun's own order is BUN_INSTALL_GLOBAL_DIR,
// then $BUN_INSTALL/install/global, then $XDG_CACHE_HOME/.bun/install/global,
// then ~/.bun/install/global. A bunfig or CLI global directory is not read.
function bunRoots() {
  const { BUN_INSTALL_GLOBAL_DIR, BUN_INSTALL, XDG_CACHE_HOME } = process.env;
  return [
    BUN_INSTALL_GLOBAL_DIR && join(BUN_INSTALL_GLOBAL_DIR, "node_modules"),
    BUN_INSTALL && join(BUN_INSTALL, "install/global/node_modules"),
    XDG_CACHE_HOME && join(XDG_CACHE_HOME, ".bun/install/global/node_modules"),
    join(homedir(), ".bun/install/global/node_modules"),
    join(homedir(), ".cache/.bun/install/global/node_modules"),
  ];
}

function npmRoot() {
  try {
    return execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

// `brew install pi-coding-agent` keeps Pi's npm tree in the formula's libexec,
// reachable through the opt link that survives upgrades.
function homebrewRoot() {
  try {
    const prefix = execFileSync("brew", ["--prefix"], { encoding: "utf8" }).trim();
    return join(prefix, "opt/pi-coding-agent/libexec/lib/node_modules");
  } catch {
    return null;
  }
}

export function findPiPackage() {
  if (process.env.PI_PACKAGE_DIR) return process.env.PI_PACKAGE_DIR;
  const roots = [npmRoot(), homebrewRoot(), ...bunRoots()];
  return (
    roots
      .flatMap((root) => (root ? [join(root, "@earendil-works/pi-coding-agent")] : []))
      .find((dir) => existsSync(join(dir, "package.json"))) ?? null
  );
}

// npm nests the package's dependencies in its own node_modules; bun's global
// directory is flat, so there they sit beside the package's scope.
/**
 * @param {string} piDir
 * @param {string} name
 */
export function piDependency(piDir, name) {
  // pnpm links the package into its virtual store; its dependencies live
  // beside that resolved package rather than beside the public symlink.
  const resolved = existsSync(piDir) ? realpathSync(piDir) : piDir;
  return (
    [
      join(piDir, "node_modules", name),
      join(resolved, "node_modules", name),
      join(resolved, "..", "..", name),
      join(piDir, "..", "..", name),
    ].find(existsSync) ?? null
  );
}

/** @param {string} piDir */
export function piCompilerPaths(piDir) {
  // The generated tsconfig lives in a temporary directory. Anchor all paths here.
  const root = resolve(piDir);
  /** @param {string} name */
  const dep = (name) => piDependency(root, name) ?? join(root, "node_modules", name);
  return {
    typeRoots: [dep("@types")],
    paths: {
      "@earendil-works/pi-coding-agent": [join(root, "dist/index.d.ts")],
      "@earendil-works/pi-ai": [join(dep("@earendil-works/pi-ai"), "dist/index.d.ts")],
      "@earendil-works/pi-agent-core": [
        join(dep("@earendil-works/pi-agent-core"), "dist/index.d.ts"),
      ],
      typebox: [join(dep("typebox"), "build/index.d.mts")],
      "typebox/*": [join(dep("typebox"), "build/*/index.d.mts")],
    },
  };
}
