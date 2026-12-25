# 12: The README and the kit's guidance section describe the quieter check

**What to build:**

- **`README.md`:** where it describes `npm run check` (the "Commands" section) and `init`'s check, describe the new output: one line per step with its time, the running line in a terminal, a failing step's last 100 lines and Númenor's explanations, the uncovered violations for `tsc` and Java, the failed steps listed at the end, the check log at `node_modules/.cache/numenor/check.log` (replaced by each check, holding everything), `--verbose` (`npm run check -- --verbose`, for example in CI), and that other options are refused. Keep it short; `docs/research/` and ADR 0016 hold the reasons.
- **`kit/guidance-section.md`:** tell agents not to cut the check's output (no `tail`, `grep` or redirect to a file) and to read the check log when they need more. Keep it to a sentence or two: the section counts toward the context budget, which `test/budget.test.ts` enforces. Existing projects keep their current section unless they change it, so nothing in `upgrade` changes.

The repo is public: examples use generic names such as `myapp`.

**Blocked by:** 01, 02, 03, 04, 05, 09, 10, 11

**Status:** ready-for-agent

**Size:** small

- [ ] The README describes the step lines, the log and its path, `--verbose`, and the refused options
- [ ] The guidance section tells agents not to cut the output and to read the log
- [ ] `test/budget.test.ts` passes, and `npm run check` passes
