# 04: Leave npm's notices out of a failed step's printed output

**What to build:** A failed step's printed output leaves out the lines that start with `npm notice run `, which npm writes to standard error. Both `npm test` and the steps that run through `npx` can print them, so this applies to every step. The check log and `--verbose` keep the tool's output exactly as it was.

Do not pass npm a log level or `--silent`: npm hands that setting on to the npm commands a project's own tests run. Other npm lines, such as `npm error`, stay.

When the log could not be written, the failing step is printed in full, as today, notices included.

**Blocked by:** none

**Status:** done

- [x] A failed `npm test` step prints the script's own output and any `npm error` lines, with no `npm notice run` line
- [x] A failed `npx` step, such as `eslint`, leaves them out too
- [x] The log and `--verbose` still hold those lines
- [x] The failure's cause and detail are never taken from a notice line
- [x] The command Númenor runs is still `npm test`, with no added flags

## Comments

- Filtered `npm notice run ` lines from standard error in `src/core/failure-detail.ts` (`checkStepOutput`, `failureDetail`, and `failureSummaryLine`) before applying the 100-line limit or selecting a failure detail/summary line, while keeping `npm error` lines, other `npm notice` lines, and standard output untouched.
- Left `formatLogDetails` unchanged so the check log, `--verbose`, and the fallback when the check log cannot be written all retain the full raw output including notices.
- Verified with `npm run check` and against real npm 12.2.3 output in a throwaway adopted project (normal, `--verbose`, `| head -n 1`, and a slow pipe reader).
