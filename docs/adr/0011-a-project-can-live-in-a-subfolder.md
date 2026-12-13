# A project can live in a subfolder of its repository

A TypeScript package is often one folder of a larger repository, with its own `package.json`. Númenor adopts the folder where `init` runs as the project: `.numenor/`, the baselines, `numenor.json` and `docs/coding-standards.md` go there, and the check runs the tools there.

Git still works on the whole repository, so the loosening guard compares against the base branch's merge-base but only looks at changes inside the project's folder. The pointer to the standards goes in the repository root's `CLAUDE.md` or `AGENTS.md`, which is what agents read, and links to the project's standards page by its path from the root.

## Considered options

- **Adopt at the repository root only**: rejected; the root would need the TypeScript tools, and any other code at the root would fall under a preset not meant for it.
