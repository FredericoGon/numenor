# 03: The check works when the log cannot be written

**What to build:** When the check log (`node_modules/.cache/numenor/check.log`) cannot be created or written, the check still runs every step and its exit code does not change. It warns once, on standard error, for example `numenor check: could not write the check log (<reason>); failing steps are printed in full.`. While the log is unavailable, a failing step prints its full output, without the 100-line limit of ticket 02, and the final `Full output: …` line is left out. If writing fails partway through (after earlier steps were logged), the same holds from then on, still with a single warning.

The change goes in the log writer and reporter added by ticket 01 (in `src/core/`). Catch the error from `ports.fs`, do not let it escape.

In tests, make the log's folder impossible to create by putting a plain file at `node_modules/.cache/numenor` (or at `node_modules/.cache`) in the throwaway project: this fails even when the tests run as root, where file permissions would not.

**Blocked by:** 01, 02

**Status:** done

**Size:** small

- [x] A passing check with an unwritable log prints the warning once, its step lines and summary, no `Full output:` line, and exits 0
- [x] A failing check with an unwritable log prints the failing step's full output (more than 100 lines when the tool printed more) and exits 1
- [x] The warning appears only once, however many steps run
- [x] Tests cover a passing and a failing check with an unwritable log

## Comments

- The warning's wording, and its going to standard error, are my choice; the spec says only that the check warns once.
- Added `writeError` to the `Output` port (wired to fd 2 in `src/adapters/output.ts` with the same `EAGAIN`/`EPIPE` handling, and buffered into `result.stderr` by `main`) so the warning is emitted synchronously on standard error as soon as a log write fails rather than waiting until the end of the check, and so `init` will share the same behaviour when ticket 11 wires up the reporter.
