---
name: verify
description: Verify Lucas Kit the way its users get it. Packs the skills archive, installs it with pnpm in a throwaway project, installs the plugin in an isolated Claude Code config, and runs the session hook. Use after changing a shipped skill, agent, hook, manifest, the packer or the generator. Skip for changes to repo docs or tests only.
---

# Verify Lucas Kit

`pnpm check` is the repo's own gate. This skill shows what lands on a user's machine from two install routes: the npm skills package and the Claude Code plugin. It never calls a model and never publishes.

## Launch

Needs Node 26, pnpm 12.30 or newer, `jq`, and the `claude` CLI. No secrets, no ports, no sign-in. Run everything in one shell, from the repo root. Two runs can go side by side.

`iso` runs a command with a temporary home folder, so your own agent folders are neither read nor changed. Never call `claude plugin` or the session hook without it.

```sh
RUN=$(mktemp -d) && : > "$RUN/.verify-run" && EVIDENCE=${VERIFY_EVIDENCE:-$(mktemp -d)} && REPO=$PWD && mkdir "$RUN/home" && echo "evidence: $EVIDENCE"
iso() { env -u CODEX_HOME -u COPILOT_HOME HOME="${RUN:?}/home" CLAUDE_CONFIG_DIR="${RUN:?}/home/claude" DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 "$@" < /dev/null; }
snap() { { git -C "$REPO" status --porcelain; git -C "$REPO" diff --binary; } | shasum; }; BEFORE=$(snap)
pnpm install --frozen-lockfile < /dev/null && pnpm generate:check && node tools/pack-skills.mjs "$RUN/vendor" && echo ready
```

Ready when the generator reports no drift and it prints `ready`.

## Doctor

Read-only. Expect the commit you mean to test, the tool versions, `right version`, and `packed from this checkout`.

```sh
git log -1 --format='%h %s'; git status --short; node --version; pnpm --version; iso claude --version
TGZ="$RUN/vendor/aranlucas-kit-skills-$(cat VERSION).tgz"; [ -f "$TGZ" ] && echo 'right version'
mkdir -p "$RUN/unpacked" && tar -xzf "$TGZ" -C "$RUN/unpacked" && diff -r -x node_modules -x dist -x .DS_Store plugins/pstack/skills "$RUN/unpacked/package/skills" && echo 'packed from this checkout'
```

## Drive

Run both, in this order. [features/README.md](features/README.md) holds the baseline and proof rules.

- [features/skills-package.md](features/skills-package.md): install the archive with pnpm, approve it, revoke it, and try to pack a broken skill.
- [features/claude-plugin.md](features/claude-plugin.md): install the plugin and read what a new session gets.

For a changed skill, also read its `SKILL.md` as the agent that gets it.

## Evidence

`$EVIDENCE` holds `package.txt`, `plugin.txt`, and `hook-claude.txt` and `hook-codex.txt` with the session text.

## Clean up

```sh
cd "$REPO"; [ "$BEFORE" = "$(snap)" ] && echo 'checkout unchanged'
[ -f "${RUN:?}/.verify-run" ] && rm -rf "$RUN"; ls "$EVIDENCE"; echo "evidence kept: $EVIDENCE"
```

## Report

Give the link counts, the inventory lines, the hook text if you changed it, and the result of each break attempt. Say that Codex, Copilot, Pi and T3 were not opened, that the skills CLI route is checked only in CI, and that no model used a skill.
