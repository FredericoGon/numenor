# The check is quiet by default and always runs everything

`numenor check` used to collect every tool's full output and print it all when it finished. On real projects that means minutes of silence and then a long log, so agents cut the output with `tail` or `grep`, and some ran the whole check again to see what they had cut off.

The check now prints one line per step as the step finishes, with the time it took. In a terminal it also shows the step that is running. It ends with the total time, the failed steps if there are any, the usual "All N steps passed, K skipped." line and the path of the check log. This holds for every language. It replaces the part of ADR 0007 that says the check prints each tool's command as it goes.

A failing step prints the last 100 lines of its output, and Númenor's own explanations in full. When a step compares its result with a baseline, the check prints the tool's own lines for each file and rule the baseline does not cover. It cannot tell which of several identical violations is the new one, so it prints them all. Warnings from a step that passes appear only in the log.

The check log, `node_modules/.cache/numenor/check.log`, always holds the full output. It is written as the check runs and replaced by the next one. Every adopted project installs Númenor through npm, so the folder exists. The check also writes a `.gitignore` holding `*` into the log's folder, as pytest and Ruff do for their caches, so the folder ignores itself and the log is never committed by accident, even in a project whose `.gitignore` does not list `node_modules/`. If the log cannot be written, the check warns, prints failing steps in full, and its result does not change.

`--verbose` prints everything and still writes the log. `numenor init` shows the same lines and writes the same log when it runs the check.

A passing check always means the same thing: every step ran, except those the check itself reports as skipped. There is no option to skip the project's tests.

The check avoids running a tool twice where that is safe. ESLint runs once, on a copy of the suppressions file with `--prune-suppressions`, which reports new violations and finds stale entries together. In a Python project, a tool runs again to look for stale entries only when its baseline has entries.

## Considered options

- **An opt-in `--quiet`**: rejected; projects tell agents to run plain `npm run check`, so few runs would use it.
- **Quiet only for agents, or full output in CI**: rejected; the same command would behave differently depending on who runs it. A CI job that wants everything passes `--verbose`.
- **Only the step name and the log's path on failure**: rejected; every failure would need a second command to understand.
- **Skipping the project's tests when something else runs them**: rejected; an agent could skip them and still report a pass. Slow tests are the project's to fix.
- **Running steps in parallel**: left out for now. In one TypeScript project it cut the four tools other than the tests from about 69 to 53 seconds, while the tests alone took about 144. It could also make tests flaky on a busy machine, and Java's steps share `target/`. Step times will show whether it is worth another look.
- **Never running any tool twice**: rejected for Python projects with a baseline. One run applies the baseline and the other ignores it, so Númenor would have to do the matching itself.
- **Reusing an earlier passing check**: out of scope. How often the check runs is up to whoever runs it.

## Consequences

Whether Java's later steps compile a second time, and what that costs, is still unknown. The step times will show it, and it becomes its own idea if it matters.
