# Lucas Kit

`@aranlucas/kit-skills` brings Lucas Kit's coding workflows into your project through [pnpm agent skills](https://pnpm.io/agent-skills). It includes planning, implementation, code review, PR workflows, and the principles they share.

These workflows require **T3 Code's MCP tools**. pnpm manages installation and agent discovery; T3 supplies the delegation and orchestration tools the skills call.

[Installation](#install) · [First task](#use) · [Command reference](docs/reference.md) · [Contributing](CONTRIBUTING.md)

![A violet toolbox opens to reveal a drawing, a loupe and a set of branching paths.](docs/images/cover.jpg)

## Install

Use **Node.js 26** and **pnpm 12.11.0 or newer**. pnpm links skills only into agent skill directories that already exist at the workspace root, so create the ones your agents read:

```shell
mkdir -p .agents/skills .claude/skills
```

Then add the package as a direct development dependency:

```shell
pnpm add -D --save-exact @aranlucas/kit-skills
pnpm approve
pnpm install
```

Select the skills capability for `@aranlucas/kit-skills` in the approval prompt. pnpm saves your decision in `pnpm-workspace.yaml`:

```yaml
permissions:
  "@aranlucas/kit-skills":
    skills: true
```

Approval applies to all bundled skills and future versions of the package. Commit `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, and the skill directories' `.gitignore` files. Global installations and `pnpm dlx` do not create skill links.

## Use

Start a new T3 thread after installation. Ask it to use `setup-pstack` to configure your models, then invoke a workflow by name:

```text
Use poteto-mode to fix the search filter.
Use architect to plan the cache redesign.
```

The [workflow reference](https://github.com/aranlucas/lucas-kit/blob/main/docs/reference.md) lists the available skills. Individual workflow scripts may need their own tools. Automatic session routing needs the [full Lucas Kit plugin](https://github.com/aranlucas/lucas-kit/tree/main/plugins/pstack); install one copy of the skills per agent directory so their names do not overlap.

To disable discovery without removing the package, set its `skills` permission to `false` and run `pnpm install`.

See [CONTRIBUTING.md](https://github.com/aranlucas/lucas-kit/blob/main/CONTRIBUTING.md) for development, upstream syncs, and releases.

## License and credits

MIT. Lucas Kit is maintained by [Lucas](https://github.com/aranlucas). It builds on Christian Bager Bach Houmann's t3-pstack, Michael Denyer's pstack-claude port, and Lauren Tan's pstack and thermos. Original copyright notices are included in the package's `LICENSE`, `LICENSE-cursor-team-kit`, `LICENSE-thermos`, and `NOTICE-skills.md`.
