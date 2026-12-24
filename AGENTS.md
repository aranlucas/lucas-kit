# Agent notes

- Verify with `pnpm check` (about a minute; needs Node 26, the pinned pnpm and jq, and may need network access). Missing ShellCheck or markdownlint-cli2 only produces a skip warning. CI separately checks upstream forks, skills CLI installation, external Pi and Lychee links.
- Use Conventional Commit PR titles (for example, `fix: require local fixtures`). Squash merges use the title to determine releases.
- Do not restore `plugins/pstack/plugin.json` during upstream merges. It made Codex truncate long skill instructions.
- Validate with TypeBox (`typebox`, `typebox/value`) and parse YAML with `yaml`. The poteto-mode tools use `commander`; simple Node entry points use `parseArgs` from `node:util`.
- A new script (`scripts/`, `bin/`, `tools/`, root scripts, or a package script that runs one) is the last resort. First try a flag of a tool already in use, then its declarative config, a maintained plugin, a one-line package script, or a test in the existing runner. A custom script's first comment names the native option that could not do it and why. It has a test, and its PR quotes that comment.
- For general-purpose code, use a well-maintained, typed library, starting with existing dependencies. A PR that adds a dependency says why; a PR that hand-writes what a library covers names the library and why it did not fit.
- Each test names a specific behavior, a credible mistake it catches, and an independently justified expected result. Test contracts, not internal structure, and do not repeat implementation logic in assertions or mocks.
- Never delete or weaken a failing test just to make the suite pass.
