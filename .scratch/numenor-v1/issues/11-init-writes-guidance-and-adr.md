# 11: `init` writes the pages, the guidance, the adoption ADR and a summary

**What to build:** The rest of adoption (spec, "Files in an adopted project"; stories 11–14). `init` now also:

- copies the pages for the project's language and pattern into `.numenor/pages/` (part of the generated `.numenor/`, so the integrity check covers them);
- adds the guidance section to `CLAUDE.md`, or to `AGENTS.md` when that is the file the project uses, creating `CLAUDE.md` when neither exists;
- creates `docs/coding-standards.md` with the link block, or adds the link block at the top of an existing one, keeping its content below;
- writes `docs/adr/NNNN-adopt-numenor.md` (next free number, creating `docs/adr/`): the decision to adopt Númenor with the hexagonal pattern as the target layout, and the starting baseline counts per kind;
- adds `.coverage` to the project's `.gitignore` (creating it when missing), since the check's pytest step writes it;
- ends with a summary: the files written, the baseline counts, and the next steps (remove rules from `docs/coding-standards.md` that repeat the kit, review, commit).

**Blocked by:** 05, 06, 10

**Status:** ready-for-agent

- [ ] On a project with an existing `docs/coding-standards.md` and `AGENTS.md`, both keep their content and gain the block and section
- [ ] The ADR's baseline counts match `numenor baseline --report`
- [ ] `check` still passes right after `init`, with the pages in `.numenor/pages/`
- [ ] `.coverage` is gitignored after `init`
- [ ] Tested through the CLI entry against temporary git repos
