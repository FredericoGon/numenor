# Existing code is held by a ratchet, not fixed at adoption

When strict checks are switched on in an existing project, its code breaks many rules at once. Fixing it all during adoption would make one change nobody can review. Instead, adoption records today's violations as a baseline, and the baseline can only shrink:

- **Lint**: a `per-file-ignores` list in the project's own Ruff config (file → rules it breaks today). The code is left untouched.
- **Types**: basedpyright's baseline file.
- **Architecture**: adoption creates the pattern's empty layer packages, so the import rules apply to new code at once; modules that existed before are listed as legacy modules outside the layers.

`numenor check` enforces the ratchet. It fails when:

- a baseline entry is stale (the violation is gone), printing the command that removes it, because a stale entry would let that file regress unnoticed;
- a new module appears outside the layers;
- anything got looser than on the base branch: the kit-owned files differ from the pinned version, a baseline grew, or the project's rule overrides were relaxed, or an inline suppression comment (`# noqa`, `# ruff: noqa`, `# ruff: ignore[...]`, `# type: ignore`, `# pyright: ignore`) was added to a Python file, or (TypeScript) `// eslint-disable…`, `/* eslint-disable… */`, `@ts-expect-error`, `@ts-ignore` or `@ts-nocheck` was added to a `.ts`, `.tsx`, `.mts` or `.cts` file; for TypeScript, a changed kit-owned `devDependencies` entry or a dropped kit config counts too (see ADR 0010). Suppressions must name their rule, and the tools flag one that silences nothing. A suppression is identified by file and comment text, so moving one is not a loosening.

Loosening on purpose is a human's decision, made with a command they run themselves and recorded in an ADR. An upgrade that switches on a new rule adds its violations to the baseline and lists them, so upgrading never turns the check red. Paying debt down is ordinary ticket work that agents can run.

## Considered options

- **Fix everything at adoption**: rejected; the change would be too large to review.
- **Start with warnings only**: rejected; warnings get ignored, and nothing stops new code adding to them.
- **Ruff's `--add-noqa`**: rejected; it puts a suppression comment on every offending line in the code.
- **Leave stale entries and loosening to review**: rejected; it is cheap to check mechanically and easy for a tired reviewer to miss.
