#!/usr/bin/env node
// Build a skills-only dependency with the root layout pnpm discovers.
// Stage outside the checkout so packaging never duplicates or edits source skills.
import { execFileSync } from "node:child_process";
import { gzipSync, gunzipSync } from "node:zlib";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { parse } from "yaml";
import { validateProsePaths, validateSkillsTree, walk } from "./validate-skills.mjs";
import { runPnpm } from "./pnpm.mjs";
import { SKILL_NOTICES } from "./plugin.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const notices = Object.keys(SKILL_NOTICES);
const packagedAgents = [
  "thermo-nuclear-review-subagent.md",
  "thermo-nuclear-code-quality-review-subagent.md",
];

// Only name and version drive packaging. Preserve optional metadata verbatim.
const packageMetadata = Type.Object({
  name: Type.String(),
  version: Type.String(),
  author: Type.Optional(Type.Unknown()),
  homepage: Type.Optional(Type.Unknown()),
  repository: Type.Optional(Type.Unknown()),
  license: Type.Optional(Type.Unknown()),
  packageManager: Type.Optional(Type.Unknown()),
  engines: Type.Optional(Type.Unknown()),
});

const skillMetadata = Type.Object({
  name: Type.String(),
  description: Type.String({ minLength: 1 }),
});

/**
 * Installers list a skill by its frontmatter, so refuse one they could not list.
 * `generate.mjs --check` holds the full rules, but it cannot load from tools/ alone.
 * @param {string} source
 */
function validateSkillMetadata(source) {
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const file = join(source, entry.name, "SKILL.md");
    if (!entry.isDirectory() || !existsSync(file)) continue;
    const block = readFileSync(file, "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    /** @type {unknown} */
    const metadata = parse(block?.[1] ?? "");
    if (!Value.Check(skillMetadata, metadata) || metadata.name !== entry.name) {
      throw new Error(
        `${entry.name}/SKILL.md: frontmatter needs name "${entry.name}" and a description`,
      );
    }
  }
}

// Skills resolve these from the plugin root: setup-pstack's checker reads models.json three
// directories above its script, and the thermos briefs read their reviewer definitions from agents/.
/**
 * @param {string} root
 * @param {string} staging
 */
function copyPluginRootFiles(root, staging) {
  const plugin = join(root, "plugins/pstack");
  cpSync(join(plugin, "models.json"), join(staging, "models.json"));
  for (const agent of packagedAgents) {
    cpSync(join(plugin, "agents", agent), join(staging, "agents", agent));
  }
}

/**
 * Stage and pack the skill tree, preserving its bundled lockfiles and executables.
 * Temporary staging is removed on success or failure; the source tree is untouched.
 * @param {string} root Source checkout containing package.json and plugins/pstack/skills.
 * @param {string} destination Directory for the resulting archive.
 * @returns {string} Absolute archive path.
 */
export function packSkills(root = repoRoot, destination = join(root, "dist")) {
  const source = join(root, "plugins/pstack/skills");
  validateSkillsTree(source);
  validateProsePaths(source);
  validateSkillMetadata(source);
  /** @type {unknown} */
  const metadata = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  if (!Value.Check(packageMetadata, metadata)) {
    throw new Error("package.json must contain a string name and version");
  }
  const { name, version, author, homepage, repository, license, packageManager, engines } =
    metadata;
  const output = resolve(destination);
  const staging = mkdtempSync(join(tmpdir(), "lucas-kit-skills-"));
  try {
    const cliBuild = join(source, "poteto-mode", "scripts", "dist");
    cpSync(source, join(staging, "skills"), {
      recursive: true,
      filter: (path) =>
        path !== cliBuild && !["node_modules", ".git", ".DS_Store"].includes(basename(path)),
    });
    for (const file of notices) cpSync(join(root, file), join(staging, file));
    copyPluginRootFiles(root, staging);
    // pnpm preserves executable resources only when the manifest lists them.
    const executableFiles = walk(join(staging, "skills"))
      .filter((file) => statSync(file).mode & 0o111)
      .map((file) => relative(staging, file).split("\\").join("/"));
    cpSync(join(root, "README.md"), join(staging, "README.md"));
    writeFileSync(
      join(staging, "package.json"),
      `${JSON.stringify(
        {
          name,
          version,
          description: "Lucas Kit agent skills for pnpm projects. Requires T3 Code's MCP tools.",
          author,
          homepage,
          repository,
          license,
          packageManager,
          engines,
          publishConfig: { access: "public", executableFiles },
          files: ["skills", "agents", "models.json", "README.md", ...notices],
        },
        null,
        2,
      )}\n`,
    );
    mkdirSync(output, { recursive: true });
    const archive = join(output, `${name.replace(/^@/, "").replace("/", "-")}-${version}.tgz`);
    const packed = runPnpm(["pack", "--json", "--out", archive], {
      cwd: staging,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (packed.error) throw packed.error;
    if (packed.status !== 0) throw new Error(packed.stdout + packed.stderr);
    // pnpm pack excludes pnpm-lock.yaml at every depth, even from explicit
    // manifest files. Skill-bundled CLIs need their exact lock for a frozen
    // bootstrap. Keep pnpm's manifest/executable handling and add only those
    // source lockfiles back into the completed archive.
    const locks = walk(join(staging, "skills"))
      .filter((file) => basename(file) === "pnpm-lock.yaml")
      .map((file) => relative(staging, file));
    if (locks.length) {
      const additions = join(staging, "lockfiles");
      for (const file of locks) {
        const target = join(additions, "package", file);
        mkdirSync(join(target, ".."), { recursive: true });
        cpSync(join(staging, file), target);
      }
      const tarball = join(staging, "packed.tar");
      writeFileSync(tarball, gunzipSync(readFileSync(archive)));
      execFileSync("tar", [
        "-rf",
        tarball,
        "-C",
        additions,
        ...locks.map((file) => join("package", file).split("\\").join("/")),
      ]);
      writeFileSync(archive, gzipSync(readFileSync(tarball)));
    }
    return archive;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  if (process.argv.length > 3) {
    console.error("usage: node tools/pack-skills.mjs [output-directory]");
    process.exitCode = 2;
  } else {
    console.log(packSkills(repoRoot, process.argv[2]));
  }
}
