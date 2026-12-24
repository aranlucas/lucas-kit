---
name: verify
description: Verify Lucas Kit the way its users get it. Packs the skills archive, installs it with pnpm in a throwaway project, installs the plugin in an isolated Claude Code config, and runs the session hook. Use after changing a shipped skill, agent, hook, manifest, the packer or the generator. Skip for changes to repo docs or tests only.
---

# Verify Lucas Kit

`pnpm check` is the repo's own gate. This skill shows what lands on a user's machine from the two install routes: the npm skills package and the Claude Code plugin. It never calls a model.

## Launch

Needs Node 26, pnpm 12.30 or newer, and the `claude` CLI for the plugin steps. No secrets, no ports, no sign-in. `CLAUDE_CONFIG_DIR` keeps your own Claude Code setup untouched, so do not skip it. Run everything in one shell, from the repo root.

```sh
pnpm install --frozen-lockfile && pnpm generate:check
OUT=$(mktemp -d); REPO=$PWD; export CLAUDE_CONFIG_DIR=$OUT/claude; mkdir "$OUT/claude"
pnpm pack:skills "$OUT/vendor"; TGZ=$(basename "$OUT"/vendor/*.tgz)
mkdir -p "$OUT/app/.agents/skills" "$OUT/app/.claude/skills" && cd "$OUT/app"
echo "{\"private\":true,\"devDependencies\":{\"@aranlucas/kit-skills\":\"file:../vendor/$TGZ\"}}" > package.json
approve() { printf "permissions:\n  '@aranlucas/kit-skills@file:../vendor/$TGZ':\n    skills: $1\n" > pnpm-workspace.yaml; }
```

Ready when the generator reports no drift and `$TGZ` names the version in `VERSION`.

## Drive

1. The skills package. Nothing is linked before approval. After it, both folders hold one link per folder in `plugins/pstack/skills`, and a linked skill opens.

```sh
pnpm install; ls .claude/skills | wc -l
approve true; pnpm install
ls .agents/skills | wc -l; ls .claude/skills | wc -l; ls "$REPO/plugins/pstack/skills" | wc -l
head -4 .claude/skills/poteto-mode/SKILL.md
```

2. The plugin. Validation passes, the install succeeds, and the inventory lists the skill, agent or hook you changed.

```sh
cd "$REPO"; claude plugin validate . && claude plugin validate plugins/pstack | tail -3
claude plugin marketplace add "$REPO" && claude plugin install lucas-kit@lucas-kit
claude plugin details lucas-kit | grep -E 'Skills|Agents|Hooks|Always-on'
```

3. The session hook prints the text a new Claude Code session reads. Read it as that agent would.

```sh
hook() { CLAUDE_PLUGIN_ROOT=$REPO/plugins/pstack plugins/pstack/hooks/session-start.sh "$1"; }
hook claude
```

Then try to break it:

```sh
echo 'session hook: off' > "$CLAUDE_CONFIG_DIR/lucas-kit-models.md"; hook claude | wc -c; hook nope; echo "exit $?"   # 4
git clone -q . "$OUT/broken" && ln -s "$REPO/node_modules" "$OUT/broken/node_modules"                                 # 5
echo '[gone](references/nope.md)' >> "$OUT/broken/plugins/pstack/skills/tdd/SKILL.md"
node "$OUT/broken/tools/pack-skills.mjs" "$OUT/never"; echo "exit $?"; ls "$OUT/never"
cd "$OUT/app"; approve false; pnpm install; ls .claude/skills | wc -l                                                  # 6
```

4. With the hook switched off in the model sheet it prints 0 bytes. An unknown runtime exits 2 and names the valid ones.
5. A skill with a dead link is not packed: exit 1, `tdd/SKILL.md -> references/nope.md (missing)`, and no archive.
6. Revoking approval removes every link.

Not covered: Codex, Copilot, Pi and T3 themselves, and how a model behaves with a skill.

## Clean up

```sh
cd "$REPO"; unset CLAUDE_CONFIG_DIR; rm -rf "${OUT:?}"
```

## Report

Give the link counts, the inventory lines, the hook text if you changed it, and the result of each break attempt. Name the hosts you did not try.
