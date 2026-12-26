# 04: Leave npm's notices out of a failed step's printed output

**What to build:** A failed step's printed output leaves out the lines that start with `npm notice run `, which npm writes to standard error. Both `npm test` and the steps that run through `npx` can print them, so this applies to every step. The check log and `--verbose` keep the tool's output exactly as it was.

Do not pass npm a log level or `--silent`: npm hands that setting on to the npm commands a project's own tests run. Other npm lines, such as `npm error`, stay.

When the log could not be written, the failing step is printed in full, as today, notices included.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] A failed `npm test` step prints the script's own output and any `npm error` lines, with no `npm notice run` line
- [ ] A failed `npx` step, such as `eslint`, leaves them out too
- [ ] The log and `--verbose` still hold those lines
- [ ] The failure's cause and detail are never taken from a notice line
- [ ] The command Númenor runs is still `npm test`, with no added flags

## Comments
