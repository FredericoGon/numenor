# 09: `numenor baseline --report`

**What to build:** The debt report (spec, "Upgrades and debt"; story 28). `numenor baseline --report` lists, per file, the remaining entries of each kind (format, lint with rule codes, types with rule names, architecture for legacy modules), then totals per kind and overall. Files are sorted by total entries, most first, so the biggest debts come first. It changes nothing.

**Blocked by:** 05, 06

**Status:** done

- [x] On a fixture project with all four kinds of debt, the report lists every entry once and the totals add up
- [x] An adopted project with no debt prints that it has none
- [x] Tested through the CLI entry

## Comments

- The report reads the baselines as they are and runs no tool, so it is fast and changes nothing. Entries that are stale still show until `--shrink`.
- A legacy module (a dotted name in `numenor.json`) is shown under its file (`myapp/legacy.py`) when the file exists, so its architecture entry sits with that file's other debt.
- Type entries are counted one per baseline entry; repeats of a rule in a file print as `rule (n)`.
- The fixture's captured output is replayed for `init`; the report itself needs none.
- Human review: on a real adopted throwaway project, `baseline --report` listed the legacy script with all four kinds of debt and totals matching the adoption ADR's starting counts (lint 4, format 1, types 5, architecture 1), and changed no file.
