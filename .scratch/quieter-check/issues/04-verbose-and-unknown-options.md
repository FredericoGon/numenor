# 04: `numenor check --verbose`, and other options refused

**What to build:** `numenor check` takes one option, `--verbose`. With it, the check prints what the log gets (each step's command, full output, explanations and result line), as each step finishes, followed by the usual summary, and it still writes the log. Through the project's script it is `npm run check -- --verbose`.

Any other argument to `numenor check` is refused with exit code 1, a message on standard error naming the argument (for example `numenor check: unknown option --verbos`), and the usage text; no step runs and the old log is left alone. Today `runCli` in `src/core/cli.ts` calls `check(cwd, version, ports)` and drops the arguments, so a misspelled `--verbose` goes unnoticed.

Changes: `src/core/cli.ts` passes the arguments on and its usage text mentions `--verbose` for `check` (the `COMMANDS` summary, or a line below the list); `src/core/check.ts` and the reporter from ticket 01 handle the option. There is no detection of agents or CI and no other option (no `--quiet`, no option to skip tests).

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] `numenor check --verbose` on a passing check prints every step's full output as the step finishes, then the summary, and writes the same log as without the option
- [ ] `numenor check --verbose` on a failing check prints the full output of every step, the failing one included, and exits 1
- [ ] `numenor check --verbos` (and any other argument) exits 1 with a message naming it, runs no tool and leaves the old log unchanged
- [ ] `numenor --help` shows `--verbose` for `check`
- [ ] Tests cover `--verbose` on a passing and a failing check, and an unknown option (in `test/check.test.ts` and `test/cli.test.ts`)

## Comments

- Whether the `Full output:` line is still printed with `--verbose` is not said in the spec; I'd keep it, since the log is still written.
