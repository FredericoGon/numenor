# 01: One seam per language

**What to build:** The refactor the spec's "Language seam" asks for, with no change in behaviour. Introduce a `Language` interface (`design.md` §1) with an implementation for Python and one for TypeScript, a registry keyed by `settings.language` with no default branch, and `Settings` as a discriminated union. Move the language-specific code out of the shared files: the branches in `check.ts` (settings parsing, `differingFiles`, `staleEntries`, the steps, placement and its messages), `upgrade.ts`, `loosening.ts`, `debt-report.ts`, `baseline.ts`, `settings.ts`, `init.ts`, and `Ports`' per-language kit accessors. Put each language under `src/core/languages/<language>/`, and update `.dependency-cruiser.cjs` to match.

**Blocked by:** None

**Status:** done

- [x] No `settings.language === …` test remains outside `languages/` and the registry
- [x] An unknown `language` in `numenor.json` is reported as an error by every command
- [x] The whole existing test suite passes unchanged, and `npm run check` passes
- [x] A new language needs one directory and one registry line, and touches no shared file (shown by a throwaway fake language in a test)
- [x] Python and TypeScript output of every command is byte-for-byte what it was (the existing fixtures and CLI tests)

## Comments

- Layout: `src/core/languages/language.ts` (the `Language` interface, `findLanguage`, `languageOf`), `registry.ts` (the `LANGUAGES` record and the `Settings` union type) and one directory per language (`python/`, `typescript/`). The shared engine (`check.ts`, `loosening.ts`, `debt-report.ts`, `baseline.ts`, `upgrade.ts`, `init.ts`) never imports a language directory; `.dependency-cruiser.cjs` enforces that (`engine-not-to-a-language`) and that languages do not import each other (`languages-independent`), with tests in `test/layers.test.ts`.
- The registry travels in `Ports.languages`, so a test can add a language without touching a shared file (`test/language-seam.test.ts`). `Ports.kit(language)` returns the shared `Kit` shape; each language narrows it with its own `pythonKit(ports)` / `typescriptKit(ports)` guard. A new language still adds its kit reader to `adapters/kit.ts` (the adapter that reads `kit/<language>/`), which is outside `core/`.
- "The existing test suite passes unchanged": no assertion changed. The test files were edited only where the code they import moved (import paths), where `Ports` changed shape (`kit` and `languages` in place of `pythonKit` and `typescriptKit`), and where `Settings` (Python's) is now `PythonSettings`.
- Behaviour that differs, all at error edges: a `numenor.json` whose `language` is missing or unknown is now an error (it used to run as Python); `numenor init` with no language flag is reported by the first registered language (same text as before) and two language flags by the shared `init` (`--python and --typescript cannot be used together`, same text as before). The "upgrade only" file list of the loosening guard is now per language (a Python project no longer treats `tsconfig.json` or `eslint-suppressions.json` as an upgrade file, and the reverse for `pyproject.toml`, `uv.lock` and Ruff configs).
- Not run here: the opt-in real end-to-end test (`NUMENOR_E2E=1`), which needs `uv` and npm downloads; the replayed fixtures and CLI tests cover the same paths.
