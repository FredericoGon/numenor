# 01: Suppressions name their rule, and a new one is a loosening

**What to build:** Spec item 1 and stories 1–2. Add `PGH004` and `RUF100` to the Ruff preset (`kit/python/ruff.toml`); set `enableTypeIgnoreComments = false` and turn on `reportIgnoreCommentWithoutRule` and `reportUnnecessaryTypeIgnoreComment` in the basedpyright preset (`kit/python/basedpyright.toml`). Extend loosening detection so an inline suppression comment added on the branch (see the spec's Implementation Decisions for the forms and how one is identified) is a loosening that `approve-loosening` can approve. Update ADR 0003, `CONTEXT.md`'s **Loosening** and the Python kit page's line on suppressions. The kit pages must stay under the context budget.

**Blocked by:** None

**Status:** done

- [x] The presets carry the new rules, and Númenor's own check passes
- [x] On a feature branch, adding `# noqa: E501`, `# pyright: ignore[reportAny]` or any other recognised form to a Python file fails the check with the suppression listed; `approve-loosening` makes it pass
- [x] Moving an existing suppression within a file is not a loosening; removing one is not a loosening
- [x] Core logic tested with in-memory fakes, and the command tested end to end against a throwaway repository
- [x] With `NUMENOR_E2E=1`, the real tools reject a blanket `# noqa` and a bare `# type: ignore` in new code

## Comments

- Suppressions are detected in `src/core/suppressions.ts`: per changed `.py`/`.pyi` file, a comment text counted more often than at the merge-base is one loosening (`suppression: added <file> "<text>"`, with `(#n)` for repeats). Moves and removals are therefore ignored. A renamed file counts as new (git diff runs with `--no-renames`).
- Detection is textual (a `# noqa` inside a string literal would also match); accepted for simplicity.
- The new real-tools e2e test (`NUMENOR_E2E=1`) was written but not run here (no uv downloads in the sandbox); a human should run `NUMENOR_E2E=1 npm test` once. The captured fixtures were not regenerated; the replay tests do not depend on the new presets' output.
- Human review: ran `NUMENOR_E2E=1`. The real tools reject a blanket `# noqa` (PGH004) and a bare `# pyright: ignore` (reportIgnoreCommentWithoutRule); a bare `# type: ignore` is not an error itself, but with `enableTypeIgnoreComments = false` it silences nothing, so the error it was meant to hide is reported. The e2e test now asserts that. Also checked by hand on a real adopted project: a feature branch adding `# noqa: F401` fails the loosening guard with the suppression listed, and passes after `approve-loosening`.
