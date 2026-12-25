# 07: ESLint runs once in the TypeScript check

**What to build:** Today a TypeScript project with a suppressions file runs ESLint twice: the `eslint` step (`npx --no-install eslint . --pass-on-unpruned-suppressions`, in `TYPESCRIPT_STEPS` in `src/core/languages/typescript/index.ts`), then `pruneLint` in `src/core/languages/typescript/baselines.ts` for the lint baseline step. Make it one run:

- When the project has `eslint-suppressions.json`, the `eslint` step copies it to a temporary file in the project folder (as `pruneLint` does with `eslint-suppressions.pruned.tmp.json`) and runs ESLint once with `--prune-suppressions --suppressions-location <copy>`. New violations fail the `eslint` step, as today. The entries missing from the copy afterwards (compared as `lintStaleFromPruned` does, after `normalizeSuppressions`) are stale and fail the `lint baseline has no stale entries` step, with the usual explanation. The project's own `eslint-suppressions.json` is never changed, and the copy is always removed, whether ESLint passes, fails or cannot be started.
- Use the `runStep` hook of the `Language` interface for the `eslint` step, and carry the stale result to the lint baseline step (for example in the `StepRun`, which already has an optional `files`; extend it if needed). If ESLint could not run or crashed, the lint baseline step reports `could not be measured` (ticket 06).
- The log shows the command that really ran, with `--prune-suppressions --suppressions-location <copy>`, not the one without a suppressions file (today the engine prints the command from the step's own `args`).
- Without a suppressions file, the `eslint` step runs as it does today and the lint baseline step runs no tool.
- `numenor baseline --shrink` keeps its own `pruneLint(…, true)`, and `init` and `upgrade` keep `--suppress-all`.

Before writing code, run ESLint at the version the kit pins (`kit/typescript/versions.json`, 10.17.0 today) on a small throwaway project with a suppressions file, a new violation and a stale entry, with `--prune-suppressions --suppressions-location <copy>`: check its exit code, that it reports the new violation, and what it writes to the copy. ADR 0016 rests on it reporting new violations and pruning together; if it does not, stop and ask on this ticket. Add that real output to `test/fixtures/typescript-tools.json` (scrubbed to `<project>`, as the file's other entries are), not written by hand.

**Blocked by:** 06

**Status:** done

- [x] With a suppressions file, the check runs ESLint once; the exact list of commands is asserted with and without a suppressions file
- [x] A new violation and a stale entry in the same run fail the `eslint` step and the lint baseline step respectively
- [x] `eslint-suppressions.json` is byte-for-byte unchanged after the check, and no temporary copy is left, also when ESLint fails or cannot be started
- [x] The log shows the ESLint command that really ran, with and without a suppressions file
- [x] ESLint crashing makes the lint baseline step report `could not be measured`
- [x] `numenor baseline --shrink` still prunes the suppressions file
- [x] Replayed-output tests in `test/check-typescript.test.ts` (or `test/typescript-baselines.test.ts`) cover the above, and an opt-in real-tools test in `test/e2e.test.ts` covers the single ESLint run with a new violation and a stale entry

## Comments

- Verified against real ESLint 10.17.0 before implementing: running `eslint . --prune-suppressions --suppressions-location <copy>` with a new violation and a stale entry exits with code 1, reports the new violation on stdout, and writes the pruned suppressions JSON to `<copy>` (without a trailing newline, normalized by `normalizeSuppressions`). Captured real output added under `eslint.pruneWithNewViolation` in `test/fixtures/typescript-tools.json`.
- Extended `StepRun` with optional `command` (logged by `src/core/check.ts` in preference to `commandLine(item)`) and `stale` (reused by `findStaleTypescript` for the lint baseline step).
- Verified both `npm run check` and the new opt-in real-tools E2E test (`NUMENOR_E2E=1 npx vitest run test/e2e.test.ts -t "runs ESLint once"`) pass.
