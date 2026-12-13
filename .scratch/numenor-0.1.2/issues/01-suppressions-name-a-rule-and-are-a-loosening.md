# 01: Suppressions name their rule, and a new one is a loosening

**What to build:** Spec item 1 and stories 1–2. Add `PGH004` and `RUF100` to the Ruff preset (`kit/python/ruff.toml`); set `enableTypeIgnoreComments = false` and turn on `reportIgnoreCommentWithoutRule` and `reportUnnecessaryTypeIgnoreComment` in the basedpyright preset (`kit/python/basedpyright.toml`). Extend loosening detection so an inline suppression comment added on the branch (see the spec's Implementation Decisions for the forms and how one is identified) is a loosening that `approve-loosening` can approve. Update ADR 0003, `CONTEXT.md`'s **Loosening** and the Python kit page's line on suppressions. The kit pages must stay under the context budget.

**Blocked by:** None

**Status:** ready-for-agent

- [ ] The presets carry the new rules, and Númenor's own check passes
- [ ] On a feature branch, adding `# noqa: E501`, `# pyright: ignore[reportAny]` or any other recognised form to a Python file fails the check with the suppression listed; `approve-loosening` makes it pass
- [ ] Moving an existing suppression within a file is not a loosening; removing one is not a loosening
- [ ] Core logic tested with in-memory fakes, and the command tested end to end against a throwaway repository
- [ ] With `NUMENOR_E2E=1`, the real tools reject a blanket `# noqa` and a bare `# type: ignore` in new code
