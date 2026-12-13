# 03: `numenor check` runs the TypeScript tools

**What to build:** Spec "Check steps (TypeScript)" and story 4. For a project whose `numenor.json` says TypeScript, `check` runs `.numenor/` integrity, `prettier --check .`, `eslint .`, `tsc --noEmit`, `depcruise src`, `npm test`, module placement and the loosening guard, printing each command, with the same summary as for Python. Module placement uses file paths (`src/old.ts`). `init --typescript` runs the check at the end and warns as for Python, with causes that fit TypeScript.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] On a clean adopted TypeScript project the check passes every step
- [ ] A lint error, a type error, an unformatted file, a core file importing an adapter, a failing test and a new file outside the layers each fail their own step
- [ ] Python projects run exactly the steps they ran before
- [ ] Tested end to end against throwaway repos with replayed tool output
