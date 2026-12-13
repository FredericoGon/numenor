# 03: `numenor check` runs the TypeScript tools

**What to build:** Spec "Check steps (TypeScript)" and story 4. For a project whose `numenor.json` says TypeScript, `check` runs `.numenor/` integrity, `prettier --check .`, `eslint .`, `tsc --noEmit`, `depcruise src`, `npm test`, module placement and the loosening guard, printing each command, with the same summary as for Python. Module placement uses file paths (`src/old.ts`). `init --typescript` runs the check at the end and warns as for Python, with causes that fit TypeScript.

**Blocked by:** 02

**Status:** done

- [x] On a clean adopted TypeScript project the check passes every step
- [x] A lint error, a type error, an unformatted file, a core file importing an adapter, a failing test and a new file outside the layers each fail their own step
- [x] Python projects run exactly the steps they ran before
- [x] Tested end to end against throwaway repos with replayed tool output

## Comments

- Steps run through `npx --no-install` (prettier, eslint, tsc, depcruise) so a missing tool fails instead of downloading; `npm test` runs as is. A `package.json` with no `test` script passes that step with a note (the test runner is the project's choice).
- Stale-entry checks are Python-only for now: the TypeScript baselines come with ticket 04. The loosening guard step runs for TypeScript (base-branch skips and errors as for Python) but compares nothing yet; its TypeScript rules are ticket 05.
- `upgrade`, `baseline` and `approve-loosening` still say they are not available for TypeScript.
- Replayed output in `test/fixtures/typescript-tools.json` was captured from the real tools (prettier, eslint, tsc, depcruise) on throwaway projects; the `npm test` output is hand-written (vitest-style). Not run against a fully adopted real project here (no network for `npm install`).
- `init` warns with TypeScript causes (existing violations, install problems, ESLint parsing).
