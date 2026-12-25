# 05: In a terminal, the check shows which step is running

**What to build:** When standard output is a terminal, the check prints `running  <name>` (without a newline) as a step starts, and the step's result line replaces it when the step finishes (return to the start of the line and clear it, for example `\r\x1b[K`, then the line from ticket 01). The line has no moving timer. When standard output is not a terminal (a pipe, a file, CI, an agent), nothing changes: no running line and no control characters. The log never holds the running line.

Add a terminal port to `src/core/ports.ts` (whether standard output is a terminal, for example `process.stdout.isTTY === true`), with its real version in `src/adapters/`, connected in `src/entrypoints/main.ts`. It may be part of the output port from ticket 01 if that reads better. The reporter from ticket 01 uses it. This applies to `--verbose` too (ticket 04), when that has landed: the running line is replaced before the step's output is printed.

The running line is also checked by eye in a real terminal before the release (ticket 13).

**Blocked by:** 01

**Status:** ready-for-agent

**Size:** small

- [ ] With the terminal port saying "terminal", each step prints `running  <name>` and its result line replaces it
- [ ] With the terminal port saying "not a terminal", the output is exactly that of ticket 01, with no `running` text and no control characters
- [ ] The log is the same in both cases
- [ ] Tests cover both cases through `main` with replaced ports
