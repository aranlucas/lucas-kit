# Claude Code plugin

Claude Code installs the whole kit as one plugin: skills, agents and a hook that adds instructions to each new session.

## Sub-features

- The marketplace and plugin manifests pass validation
- Every skill and agent in the checkout is in the installed plugin
- The session hook prints instructions for Claude Code and for Codex
- The user can switch the hook off

## How to get to it (user POV)

Run `/plugin marketplace add aranlucas/lucas-kit`, then `/plugin install lucas-kit@lucas-kit`, and start a new session.

## Driving it with the claude CLI

Preconditions: the shell and baseline from [README.md](README.md).

1. Validate and install. Expect `Validation passed` twice, two success lines, and an inventory with skills, agents and one `SessionStart` hook.

   ```sh
   { for m in . plugins/pstack; do iso claude plugin validate $m | tail -1; done
     iso claude plugin marketplace add "$REPO"; iso claude plugin install lucas-kit@lucas-kit
     iso claude plugin details lucas-kit | grep -E 'Skills|Agents|Hooks|Always-on'; } 2>&1 | tee "$EVIDENCE/plugin.txt"
   ```

2. Compare the installed files with this checkout. Expect `installed this checkout`.

   ```sh
   AT=$(jq -r '.plugins["lucas-kit@lucas-kit"][0].installPath' "$RUN/home/claude/plugins/installed_plugins.json")
   (for d in skills agents hooks; do diff -r -x node_modules -x dist -x .DS_Store "plugins/pstack/$d" "$AT/$d" || exit 1; done) && echo 'installed this checkout'
   ```

3. Run the installed hook. Read both texts as the agent that gets them. Expect each to name the `poteto-mode` skill.

   ```sh
   hook() { iso env CLAUDE_PLUGIN_ROOT="$AT" "$AT/hooks/session-start.sh" "$1"; }
   for r in claude codex; do hook $r | tee "$EVIDENCE/hook-$r.txt"; done; grep -c poteto-mode "$EVIDENCE"/hook-*.txt
   ```

4. Switch the hook off in the model sheet, then ask for an unknown runtime. Expect `0` bytes, then a message that names the valid runtimes and `exit 2`.

   ```sh
   echo 'session hook: off' > "$RUN/home/claude/lucas-kit-models.md"; hook claude | wc -c
   hook nope; echo "exit $?"
   ```

## Gotchas

- The hook reads the model sheet from the agent's config folder. Without `iso` it reads your real one.
