# 14: Upgrade a TypeScript project with a suppressions file and compare its check time

**What to build:** After the release, upgrade one adopted TypeScript project that has an `eslint-suppressions.json` to 0.5.0 first, with `numenor upgrade` on a branch of its own (the project is named in its own repository, never here). Run its check and compare the total time with the 156-second median measured before, and note the `eslint` step's time. If its CI should show the full output, add `--verbose` to its CI command. Then the other projects can upgrade.

Record in this ticket's Comments the check's total and step times, the comparison with 156 seconds, and anything the new output got wrong, with generic names only.

**Blocked by:** 13

**Status:** done

- [x] The project's check passes on the upgrade branch
- [x] Its total and `eslint` step times are recorded here and compared with the 156-second median

## Comments

- Upgraded from 0.3.1 to 0.5.0 on a branch of its own. The check passes there, with no new baseline entries. The project has no CI that runs the check, so `--verbose` was not needed.
- The check was timed three times before and three times after, on the same code: a median of 182.0 s with 0.3.1 (200.4, 181.0, 182.0) and 164.8 s with 0.5.0 (164.8, 165.2, 164.5), about 17 s (9%) faster. ESLint went from 37.0 s in two passes to 18.8 s in one, which is nearly all of the gain.
- Against the 156-second median: 164.8 s is about 9 s slower, but the project's code has changed since that measurement, so the before and after on the same code is the fair comparison.
- Median-run step times with 0.5.0: `npm test` about 130 s, `eslint` 18.8 s, format baseline 5.4 s, `tsc` 4.7 s, `prettier` 4.1 s, `depcruise` 2.0 s. What remains is mostly the project's own tests.
- What was wrong or unclear, none of it blocking the other upgrades:
  - `numenor upgrade` rewrote `eslint-suppressions.json` without its final newline and did not list the file among those it changed.
  - When a branch mixes the upgrade with source changes, the loosening guard lists the upgrade's own `.numenor/` edits as loosenings, and does not say that an upgrade needs a branch of its own.
  - In a project in a subfolder, the log's path is printed relative to that subfolder, so it does not resolve from the repository root.
  - npm's own `npm notice run` lines appear in the output of failed steps.
