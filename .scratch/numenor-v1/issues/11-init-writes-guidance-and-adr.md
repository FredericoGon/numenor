# 11: `init` writes the pages, the guidance, the adoption ADR and a summary

**What to build:** The rest of adoption (spec, "Files in an adopted project"; stories 11–14). `init` now also:

- copies the pages for the project's language and pattern into `.numenor/pages/` (part of the generated `.numenor/`, so the integrity check covers them);
- adds the guidance section to `CLAUDE.md`, or to `AGENTS.md` when that is the file the project uses, creating `CLAUDE.md` when neither exists;
- creates `docs/coding-standards.md` with the link block, or adds the link block at the top of an existing one, keeping its content below;
- writes `docs/adr/NNNN-adopt-numenor.md` (next free number, creating `docs/adr/`): the decision to adopt Númenor with the hexagonal pattern as the target layout, and the starting baseline counts per kind;
- adds `.coverage` to the project's `.gitignore` (creating it when missing), since the check's pytest step writes it;
- ends with a summary: the files written, the baseline counts, and the next steps (remove rules from `docs/coding-standards.md` that repeat the kit, review, commit).

**Blocked by:** 05, 06, 10

**Status:** done

- [x] On a project with an existing `docs/coding-standards.md` and `AGENTS.md`, both keep their content and gain the block and section
- [x] The ADR's baseline counts match `numenor baseline --report`
- [x] `check` still passes right after `init`, with the pages in `.numenor/pages/`
- [x] `.coverage` is gitignored after `init`
- [x] Tested through the CLI entry against temporary git repos

## Comments

- `numenor baseline --report` does not exist yet (ticket 09). The ADR carries the same counts `init` prints in its summary and that `recordBaselines` returns, which is what the report will read; the test compares the ADR with the summary.
- Guidance file choice: `CLAUDE.md` if it exists, else `AGENTS.md` if it exists, else a new `CLAUDE.md`. Only one is written, to avoid doubling what agents read.
- The pages, guidance section and link block now travel in the `PythonKit` port, and the pages are part of `generateNumenorDir`, so the integrity check covers `.numenor/pages/`.
- Existing check tests that approve a loosening now expect ADR numbers 0002/0003, since `init` writes 0001.
- Human review: checked end to end with real tools on a throwaway repo holding `AGENTS.md`, an existing `docs/coding-standards.md`, `docs/adr/0003-*.md` and a `.gitignore` without a final newline. `AGENTS.md` and the standards page kept their content and gained the section and block, no `CLAUDE.md` was created, the ADR became `0004-adopt-numenor.md` with the summary's counts, `.coverage` was appended on its own line, and `check` passed all 11 steps.
