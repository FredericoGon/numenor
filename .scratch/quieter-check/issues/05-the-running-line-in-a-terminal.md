# 05: In a terminal, the check shows which step is running

**What to build:** When standard output is a terminal, the check prints `running  <name>` (without a newline) as a step starts, and the step's result line replaces it when the step finishes (return to the start of the line and clear it, for example `\r\x1b[K`, then the line from ticket 01). The line has no moving timer. When standard output is not a terminal (a pipe, a file, CI, an agent), nothing changes: no running line and no control characters. The log never holds the running line.

Add a terminal port to `src/core/ports.ts` (whether standard output is a terminal, with `isatty(1)` from `node:tty`), with its real version in `src/adapters/`, connected in `src/entrypoints/main.ts`. It may be part of the output port from ticket 01 if that reads better. The reporter from ticket 01 uses it. This applies to `--verbose` too (ticket 04), when that has landed: the running line is replaced before the step's output is printed.

Do not use `process.stdout.isTTY`: reading it on a pipe makes standard output non-blocking, and the output adapter's `fs.writeSync` (ticket 01) then writes only the first 64 KB, with no error. In a trial, 65,536 of 400,001 characters came out; with `isatty(1)` all of them did.

The running line is also checked by eye in a real terminal before the release (ticket 13).

**Blocked by:** 01

**Status:** ready-for-agent

**Size:** small

- [ ] With the terminal port saying "terminal", each step prints `running  <name>` and its result line replaces it
- [ ] With the terminal port saying "not a terminal", the output is exactly that of ticket 01, with no `running` text and no control characters
- [ ] The log is the same in both cases
- [ ] Output larger than 64 KB, written through the real adapters to a pipe whose reader starts late, arrives complete (a test starts a small Node process for this)
- [ ] Tests cover both terminal cases through `main` with replaced ports
