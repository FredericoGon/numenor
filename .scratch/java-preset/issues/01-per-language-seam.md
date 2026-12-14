# 01: One seam per language

**What to build:** The refactor the spec's "Language seam" asks for, with no change in behaviour. Introduce a `Language` interface (`design.md` §1) with an implementation for Python and one for TypeScript, a registry keyed by `settings.language` with no default branch, and `Settings` as a discriminated union. Move the language-specific code out of the shared files: the branches in `check.ts` (settings parsing, `differingFiles`, `staleEntries`, the steps, placement and its messages), `upgrade.ts`, `loosening.ts`, `debt-report.ts`, `baseline.ts`, `settings.ts`, `init.ts`, and `Ports`' per-language kit accessors. Put each language under `src/core/languages/<language>/`, and update `.dependency-cruiser.cjs` to match.

**Blocked by:** None

**Status:** ready-for-agent

- [ ] No `settings.language === …` test remains outside `languages/` and the registry
- [ ] An unknown `language` in `numenor.json` is reported as an error by every command
- [ ] The whole existing test suite passes unchanged, and `npm run check` passes
- [ ] A new language needs one directory and one registry line, and touches no shared file (shown by a throwaway fake language in a test)
- [ ] Python and TypeScript output of every command is byte-for-byte what it was (the existing fixtures and CLI tests)
