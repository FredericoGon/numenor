# 04: TypeScript baselines and their stale-entry checks

**What to build:** Spec "Baselines", stories 5, 6, 8 and 11; ADR 0010. At `init --typescript` on a project with violations: run `eslint --suppress-all` (writes `eslint-suppressions.json`), list the files Prettier would change in `.prettierignore` between Númenor's markers, record `tsc` errors as error code counts per file in `.numenor-baseline/types.json`, and list existing source files outside the layers as legacy modules. The type step fails only on errors the baseline does not cover. The stale-entry steps fail on stale entries in each of the three baselines, and `baseline --shrink` removes them (`eslint --prune-suppressions` for lint). `baseline --report` lists TypeScript debt.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] On a throwaway project with lint, format and type violations and a file outside the layers, `init` then `check` passes, and no source file changed
- [ ] Fixing a baselined violation makes the check fail with a stale entry; `baseline --shrink` makes it pass
- [ ] A new violation in a baselined file fails the check
- [ ] `baseline --report` lists per-file debt and totals
- [ ] Core logic tested with in-memory fakes; commands end to end with replayed tool output
