# 01: `upgrade` lists the baseline files it changed

**What to build:** `numenor upgrade` tells the maintainer about every baseline file it changed, and leaves `eslint-suppressions.json` in Númenor's standard layout.

- After `init` and `upgrade`, `eslint-suppressions.json` is written as the check's pruning already writes it (`normalizeSuppressions` in `src/core/languages/typescript/baselines.ts`): two-space JSON with a final newline. That function's error text names only the pruned temporary file; make it name the file it was given.
- In all three languages, the upgrade's summary lists the baseline files whose content differs from before the upgrade, under the heading "Changed baseline files:", after the kit-owned files. Compare content before and after, so a file that was rewritten with the same content is not listed. Leave the heading out when there are none.
- A file that also holds a kit-owned part, such as `pyproject.toml`, can appear under both headings.

**Blocked by:** none

**Status:** done

- [x] After a TypeScript `init` and after an `upgrade`, `eslint-suppressions.json` ends with a newline, even when the ESLint run wrote it without one
- [x] A TypeScript upgrade that changes `eslint-suppressions.json`, `.prettierignore` or `.numenor-baseline/types.json` lists each changed file under "Changed baseline files:"
- [x] Python and Java upgrades that grow a baseline list its file in the same way
- [x] An upgrade that changes no baseline file prints no such heading

## Comments

- Snapshot baseline file contents immediately around each language's baseline-updating step (`trackChangedFiles` in `src/core/upgrade-support.ts`), so `pyproject.toml` appears under "Changed baseline files:" only when the baseline update actually changes it (while still appearing under both headings when both the `numenor` dependency group and the Ruff baselines change).
- Changed `upgradeReport` to accept a structured `UpgradeReport` object instead of six positional arguments.
