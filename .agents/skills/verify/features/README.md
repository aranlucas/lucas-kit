# Feature map

| File | What it covers |
| --- | --- |
| [skills-package.md](skills-package.md) | The npm archive: approval, linked skills, revocation, and refusal of broken skills |
| [claude-plugin.md](claude-plugin.md) | The Claude Code plugin: validation, install, inventory and session hook |

## Baseline

The shell from [SKILL.md](../SKILL.md) is open, launch printed `ready`, and the doctor printed `right version` and `packed from this checkout`. Edits happen only in copies under `$RUN`.

## Proof rules

- Compare counts with the folders in `plugins/pstack/skills`, not with a number written here.
- A refusal must exit 1, name the file, and leave no archive.
- Never run `pnpm stage`, `pnpm publish` or the live tests listed in `CONTRIBUTING.md`.

## Adding a file

`.claude/skills/verify` links to each file here, one by one, because the generator tests cannot read a linked folder. Add a link for a new file: `ln -s ../../../../.agents/skills/verify/features/<name>.md .claude/skills/verify/features/`.
