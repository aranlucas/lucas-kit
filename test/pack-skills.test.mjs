import { expect, test } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packSkills } from "@/tools/pack-skills.mjs";

test.each([{}, { name: null, version: "1.0.0" }, { name: "example", version: 1 }])(
  "invalid package metadata fails before creating an archive: %j",
  (metadata) => {
    const root = mkdtempSync(join(tmpdir(), "pstack-invalid-pack-"));
    try {
      mkdirSync(join(root, "plugins/pstack/skills"), { recursive: true });
      writeFileSync(join(root, "package.json"), JSON.stringify(metadata));

      expect(() => packSkills(root)).toThrow("package.json must contain a string name and version");
      expect(existsSync(join(root, "dist"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);

test.each([
  ["no frontmatter", "# Example\n"],
  ["another folder's name", "---\nname: other\ndescription: Example.\n---\n"],
  ["no description", "---\nname: example\n---\n"],
])("a skill with %s is refused before creating an archive", (_, skill) => {
  const root = mkdtempSync(join(tmpdir(), "pstack-unlisted-skill-"));
  try {
    const directory = join(root, "plugins/pstack/skills/example");
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, "SKILL.md"), skill);
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({ name: "example", version: "1.0.0" }),
    );

    expect(() => packSkills(root)).toThrow(
      'example/SKILL.md: frontmatter needs name "example" and a description',
    );
    expect(existsSync(join(root, "dist"))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
