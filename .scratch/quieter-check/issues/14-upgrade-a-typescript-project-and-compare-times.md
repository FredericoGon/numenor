# 14: Upgrade a TypeScript project with a suppressions file and compare its check time

**What to build:** After the release, upgrade one adopted TypeScript project that has an `eslint-suppressions.json` to 0.5.0 first, with `numenor upgrade` on a branch of its own (the project is named in its own repository, never here). Run its check and compare the total time with the 156-second median measured before, and note the `eslint` step's time. If its CI should show the full output, add `--verbose` to its CI command. Then the other projects can upgrade.

Record in this ticket's Comments the check's total and step times, the comparison with 156 seconds, and anything the new output got wrong, with generic names only.

**Blocked by:** 13

**Status:** ready-for-human

- [ ] The project's check passes on the upgrade branch
- [ ] Its total and `eslint` step times are recorded here and compared with the 156-second median
