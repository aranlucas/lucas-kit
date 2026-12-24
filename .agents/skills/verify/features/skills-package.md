# Skills package

A project adds `@aranlucas/kit-skills` as a development dependency. After the user approves it, pnpm links each skill into the project's agent folders.

## Sub-features

- Nothing is linked before approval
- After approval, one link per skill in `.agents/skills` and `.claude/skills`
- Revoking approval removes every link
- A broken skill cannot be shipped

## How to get to it (user POV)

Run `pnpm add -D @aranlucas/kit-skills`, approve its skills, and open the project in an agent.

## Driving it with pnpm

Preconditions: the shell and baseline from [README.md](README.md).

1. Install the archive in an empty project, without approval. Expect a line that says approval is awaited, and `links: 0 0`.

   ```sh
   APP="$RUN/app" && mkdir -p "$APP/.agents/skills" "$APP/.claude/skills"
   echo "{\"private\":true,\"devDependencies\":{\"@aranlucas/kit-skills\":\"file:../vendor/$(basename "$TGZ")\"}}" > "$APP/package.json"
   approve() { printf "permissions:\n  '@aranlucas/kit-skills@file:../vendor/%s':\n    skills: %s\n" "$(basename "$TGZ")" "$1" > "$APP/pnpm-workspace.yaml"; }
   add() { (cd "$APP" && iso pnpm install --store-dir "$RUN/store"; echo "links:" $(ls .agents/skills | wc -l) $(ls .claude/skills | wc -l)) 2>&1 | tee -a "$EVIDENCE/package.txt"; }
   add
   ```

2. Approve it. Expect both counts to equal the number after them, then `skills match` and the start of a skill read through its link.

   ```sh
   approve true; add; ls plugins/pstack/skills | wc -l
   diff <(ls plugins/pstack/skills) <(ls "$APP/.claude/skills") && echo 'skills match'
   head -4 "$APP/.claude/skills/poteto-mode/SKILL.md" | cut -c1-120
   ```

3. Revoke it. Expect `links: 0 0`.

   ```sh
   approve false; add
   ```

4. Break a skill in a copy, twice. Expect the packer to exit 1 with `tdd/SKILL.md -> references/nope.md (missing)`, the generator check to exit 1 with `frontmatter name "undefined" != directory "tdd"`, and `no archive`.

   ```sh
   copy() { mkdir "$RUN/$1" && git ls-files | tar -cf - -T - | tar -xf - -C "$RUN/$1" && ln -s "$REPO/node_modules" "$RUN/$1/node_modules"; }
   S=plugins/pstack/skills/tdd/SKILL.md
   copy link && echo '[gone](references/nope.md)' >> "$RUN/link/$S" && { node "$RUN/link/tools/pack-skills.mjs" "$RUN/never"; echo "exit $?"; } 2>&1 | grep -E 'SKILL.md ->|^exit' | tee -a "$EVIDENCE/package.txt"
   copy front && echo '# No frontmatter' > "$RUN/front/$S" && { node "$RUN/front/tools/generate.mjs" --check; echo "exit $?"; } 2>&1 | grep -E 'frontmatter name|^exit' | tee -a "$EVIDENCE/package.txt"
   [ ! -e "$RUN/never" ] && echo 'no archive'
   ```

## Gotchas

- Approval is tied to the archive's path relative to the project, and its version. An absolute path in the approval is ignored without an error.
- The release runs the generator check before it packs. Run both checks here too.
