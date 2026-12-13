# Númenor 0.2.0: close the suppression gap and fix three adoption problems

**Status:** planned

## Problem Statement

The first adoption in a real project, and the first debt tickets run there by agents, showed four problems:

1. **Suppressions are free.** The loosening guard notices a baseline growing, but not a new inline suppression (`# noqa`, `# ruff: noqa`, `# ruff: ignore[...]`, `# type: ignore`, `# pyright: ignore`). An agent can silence a violation in new code without any human agreeing, and nothing makes a suppression name the rule it silences, although the Python kit page asks for that. (Issue: none; found in review.)
2. **Two "Coding standards" sections.** When `CLAUDE.md` or `AGENTS.md` already has a `## Coding standards` section, `init` appends the kit's section after it, so the file has two sections with the same heading and possibly conflicting instructions. (#13)
3. **A check that fails right after `init`, silently.** Tests are not baselined, so a project whose dependencies are not declared in `pyproject.toml`, or whose tests need a `pythonpath`, fails pytest right after `init`, and `init`'s summary gives no hint. (#14)
4. **A symlinked file counted twice.** Ruff and basedpyright report the same violations under a symlink's path and its target's, so the debt is recorded twice and the totals are inflated. (#15)

## Solution

1. **Suppressions name their rule, and a new one is a loosening.**
   - The Ruff preset selects `PGH004` (a `noqa` must name its codes) and `RUF100` (a suppression must silence something).
   - The basedpyright preset sets `enableTypeIgnoreComments = false` and turns on `reportIgnoreCommentWithoutRule` and `reportUnnecessaryTypeIgnoreComment`, so a type suppression must be `# pyright: ignore[rule]` and must silence something.
   - The loosening guard treats an inline suppression comment added on the branch (in a line added to a `.py` or `.pyi` file, compared with the merge-base, as for the other loosenings) as a loosening. The check fails until a human runs `approve-loosening`, as for baseline growth.
   - An existing project picks up the new rules through `numenor upgrade`, which baselines what they find, as for any new rule.
2. **`init` replaces an existing "Coding standards" section** in `CLAUDE.md` or `AGENTS.md` with the kit's, instead of adding a second one, and its summary says it did, so the maintainer can move anything project-specific into `docs/coding-standards.md`. The old text stays visible in the adoption's diff.
3. **`init` runs the check at the end.** When a step fails, `init` still exits 0 (the adoption is written), but its summary names the failing steps and the usual causes: dependencies not declared in `pyproject.toml`, and a missing `[tool.pytest.ini_options] pythonpath`. There is no flag to skip it.
4. **A symlinked file's debt is counted once.** `baseline --report` counts a file that is a symlink to another file in the repository once, under the target's path, and notes the link. The baselines keep both paths, because Ruff and basedpyright report the file under both and apply the baselines by path (recording only the target fails the check). A symlink to a file outside the repository is reported under its own path.

0.2.0 is then released and the pilot project upgraded through `numenor upgrade` on an upgrade-only branch.

## User Stories

1. As a maintainer, I want every inline suppression to name the rule it silences, so that a reader knows what was silenced and the tools can tell when it is no longer needed.
2. As a maintainer, I want a suppression added on a branch to fail the check until I approve it, so that an agent cannot silence a violation without my agreement.
3. As a maintainer adopting the kit, I want `init` to replace my old "Coding standards" section, so that agents read one set of instructions.
4. As a maintainer adopting the kit, I want `init` to tell me when the check fails right after adoption, and the likely cause, so that I fix it before opening the adoption's pull request.
5. As a maintainer, I want a symlinked file's debt counted once, so that the debt report is accurate.

## Implementation Decisions

- The suppression comments the guard recognises: `# noqa` (with or without codes), `# ruff: noqa`, `# ruff: ignore[...]`, `# type: ignore` (with or without a bracket), `# pyright: ignore` (with or without a bracket). A suppression loosening is identified by file and the comment's text (not its line number, which moves), so it fits the existing fingerprint: one entry per added suppression.
- A moved suppression (removed from one line and added to another in the same file, with the same text) is not a loosening.
- An upgrade-only branch changes no source, so it adds no suppressions.
- ADR 0003 and `CONTEXT.md`'s **Loosening** gain the suppression rule; the Python kit page's line on suppressions says which form to use.
- The kit-owned files change and the Python preset adds rules, so by `docs/releasing.md` this is a minor version: 0.2.0. (It was planned as 0.1.2, which is why this folder keeps that name.)

## Testing Decisions

As in v1: core logic through the core's interface with in-memory fakes; commands end to end against throwaway git repositories with replayed tool output; the opt-in real end-to-end test (`NUMENOR_E2E=1`) extended where a story needs the real tools (the presets' new rules, a symlink).

## Out of Scope

- Requiring a written reason after each suppression.
- Any other change to `init`'s guidance or the kit pages.
- The TypeScript preset.

## Further Notes

- This repo is public: tickets, fixtures and examples use generic names (`myapp`), never the pilot project's name.
