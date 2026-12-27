import { expect, test } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import sourcePackage from "../package.json" with { type: "json" };
import { packSkills } from "@/tools/pack-skills.mjs";
import { runPnpm } from "@/tools/pnpm.mjs";
import { validateSkillsTree, walk } from "@/tools/validate-skills.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const sourceSkills = join(repoRoot, "plugins/pstack/skills");
const packageName = sourcePackage.name;
const archiveName = `${packageName.replace(/^@/, "").replace("/", "-")}-${sourcePackage.version}.tgz`;
const pnpmVersion = runPnpm(["--version"]).stdout?.trim();
const [major, minor] = (pnpmVersion ?? "").split(".").map(Number);
const supportsSkills = major > 12 || (major === 12 && minor >= 11);

const notices = ["LICENSE", "LICENSE-cursor-team-kit", "LICENSE-thermos", "NOTICE-skills.md"];

test("the skills archive carries every resource and license without plugin runtime dependencies", () => {
  const root = mkdtempSync(join(tmpdir(), "pstack-pack-test-"));
  try {
    // Simulate a checkout after installing and building the vendored CLI.
    const fixture = join(root, "source");
    mkdirSync(fixture);
    cpSync(join(repoRoot, "package.json"), join(fixture, "package.json"));
    cpSync(join(repoRoot, "README.md"), join(fixture, "README.md"));
    for (const name of notices) {
      cpSync(join(repoRoot, name), join(fixture, name));
    }
    cpSync(
      join(repoRoot, "plugins/pstack/models.json"),
      join(fixture, "plugins/pstack/models.json"),
    );
    cpSync(join(repoRoot, "plugins/pstack/agents"), join(fixture, "plugins/pstack/agents"), {
      recursive: true,
    });
    cpSync(sourceSkills, join(fixture, "plugins/pstack/skills"), {
      recursive: true,
      filter: (path) => !path.endsWith("/node_modules"),
    });
    const scripts = join(fixture, "plugins/pstack/skills/poteto-mode/scripts");
    mkdirSync(join(scripts, "node_modules/fixture"), { recursive: true });
    writeFileSync(join(scripts, "node_modules/fixture/local.txt"), "local");
    mkdirSync(join(scripts, "dist"), { recursive: true });
    writeFileSync(join(scripts, "dist/local.js"), "// local build");
    writeFileSync(join(scripts, ".DS_Store"), "local");

    const archive = packSkills(fixture, join(root, "output"));
    const unpacked = join(root, "unpacked");
    mkdirSync(unpacked);
    execFileSync("tar", ["-xzf", archive, "-C", unpacked]);
    const packed = join(unpacked, "package");
    /** @type {unknown} */
    const manifest = JSON.parse(readFileSync(join(packed, "package.json"), "utf8"));
    expect(manifest).toMatchObject({
      name: packageName,
      version: sourcePackage.version,
      publishConfig: { access: "public" },
    });
    expect(manifest).toHaveProperty("engines", { node: "26.x" });
    expect(readFileSync(join(packed, "README.md"))).toEqual(
      readFileSync(join(repoRoot, "README.md")),
    );
    for (const key of ["private", "dependencies", "peerDependencies", "scripts", "pi"])
      expect(manifest).not.toHaveProperty(key);
    const installedSkills = join(packed, "skills");
    /** @param {string} dir */
    const resources = (dir) =>
      walk(dir)
        .map((file) => relative(dir, file))
        .filter((file) => !file.endsWith(".DS_Store"));
    const expected = resources(sourceSkills).filter(
      (file) => !file.startsWith(join("poteto-mode", "scripts", "dist/")),
    );
    expect(resources(installedSkills)).toEqual(expected);
    for (const file of expected) {
      expect(readFileSync(join(installedSkills, file))).toEqual(
        readFileSync(join(sourceSkills, file)),
      );
      expect(lstatSync(join(installedSkills, file)).mode & 0o111).toBe(
        lstatSync(join(sourceSkills, file)).mode & 0o111,
      );
    }
    expect(existsSync(join(installedSkills, "poteto-mode/scripts/node_modules"))).toBe(false);
    for (const name of notices) {
      expect(readFileSync(join(packed, name))).toEqual(readFileSync(join(repoRoot, name)));
    }
    validateSkillsTree(installedSkills);
    expect(readdirSync(join(root, "output"))).toEqual([archiveName]);

    // The plugin-root files the skills read must sit where the extracted skills
    // look for them, and the two consumers must run against that layout.
    expect(readFileSync(join(packed, "models.json"))).toEqual(
      readFileSync(join(repoRoot, "plugins/pstack/models.json")),
    );
    expect(readdirSync(join(packed, "agents")).toSorted()).toEqual([
      "thermo-nuclear-code-quality-review-subagent.md",
      "thermo-nuclear-review-subagent.md",
    ]);
    for (const agent of readdirSync(join(packed, "agents"))) {
      expect(readFileSync(join(packed, "agents", agent))).toEqual(
        readFileSync(join(repoRoot, "plugins/pstack/agents", agent)),
      );
    }
    const checker = join(installedSkills, "setup-pstack/scripts/t3-sheet.mjs");
    const emptySheet = join(root, "sheet.md");
    const catalog = join(root, "catalog.json");
    writeFileSync(emptySheet, "");
    writeFileSync(catalog, JSON.stringify({ providers: [] }));
    // Reading models.json is the point: a missing file throws ENOENT, not a sheet problem.
    const ran = spawnSync(process.execPath, [checker, emptySheet, catalog], { encoding: "utf8" });
    expect(ran.stderr).not.toContain("ENOENT");
    expect(ran.status === 0 || ran.status === 1, ran.stderr).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);

test("pnpm approves, links, reinstalls, and revokes the vendored skills", () => {
  expect(supportsSkills, `pnpm >=12.11.0 required; found ${pnpmVersion}`).toBe(true);
  const root = mkdtempSync(join(tmpdir(), "pstack-pnpm-test-"));
  try {
    const vendor = join(root, "vendor");
    const archive = packSkills(repoRoot, vendor);
    writeFileSync(
      join(root, "package.json"),
      `${JSON.stringify({
        private: true,
        packageManager: sourcePackage.packageManager,
        devDependencies: {
          [packageName]: `file:vendor/${relative(vendor, archive)}`,
        },
      })}\n`,
    );
    // pnpm links into agent skill directories that already exist. pnpm
    // 12.30 ignores a project's non-empty skills.dirs, so the documented
    // setup creates the directories instead. Isolate the global config so a
    // developer's own skills.dirs cannot stand in for that behavior.
    const skillDirs = [".agents/skills", ".claude/skills"];
    for (const dir of skillDirs) mkdirSync(join(root, dir), { recursive: true });
    /** @param {boolean} approved */
    const permission = (approved) =>
      `permissions:\n  '${packageName}@file:vendor/${relative(vendor, archive)}':\n    skills: ${String(approved)}\n`;
    const workspace = join(root, "pnpm-workspace.yaml");
    /** @param {...string} args */
    const install = (...args) => {
      const result = runPnpm(["install", "--offline", ...args], {
        cwd: root,
        env: { ...process.env, CI: "true", XDG_CONFIG_HOME: join(root, "config") },
      });
      expect(result.status, result.error?.message ?? result.stdout + result.stderr).toBe(0);
    };
    const skillNames = readdirSync(sourceSkills).filter((name) =>
      existsSync(join(sourceSkills, name, "SKILL.md")),
    );
    writeFileSync(workspace, "");
    install();
    expect(existsSync(join(root, `.agents/skills/poteto-mode`))).toBe(false);

    writeFileSync(workspace, permission(true));
    install("--frozen-lockfile");
    for (const dir of skillDirs) {
      const skills = join(root, dir);
      for (const name of skillNames) {
        const link = join(skills, name);
        expect(lstatSync(link).isSymbolicLink()).toBe(true);
        expect(readFileSync(join(link, "SKILL.md"))).toEqual(
          readFileSync(join(sourceSkills, name, "SKILL.md")),
        );
      }
      // Resolve a real cross-skill path through the installed symlink, including
      // a principle leaf. pnpm's symlinks must not break sibling resolution.
      const architect = join(skills, "architect");
      for (const file of [
        "../poteto-mode/references/t3-tools.md",
        "../principle-model-the-domain/SKILL.md",
      ]) {
        expect(readFileSync(`${architect}/${file}`).length).toBeGreaterThan(0);
      }
      const ignored = readFileSync(join(skills, ".gitignore"), "utf8").split(/\r?\n/);
      expect(ignored).toContain("# pnpm");
      for (const name of skillNames) expect(ignored).toContain(`/${name}`);
    }
    expect(readFileSync(join(root, "pnpm-lock.yaml"), "utf8")).toContain("integrity:");
    rmSync(join(root, "node_modules"), { recursive: true, force: true });
    install("--frozen-lockfile");
    expect(readFileSync(join(root, `.agents/skills/poteto-mode/SKILL.md`)).length).toBeGreaterThan(
      0,
    );
    writeFileSync(workspace, permission(false));
    install("--frozen-lockfile");
    expect(existsSync(join(root, `.agents/skills/poteto-mode`))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);
