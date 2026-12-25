# A quieter, faster check

**Status:** ready-for-planner

From idea [numenor#50](https://github.com/FredericoGon/numenor/issues/50). The decisions and rejected options are in ADR 0016.

## Problem Statement

`numenor check` collects every tool's full output and prints it all when it finishes. On real projects this causes four problems:

1. **Minutes of silence.** A check takes a median of 156 seconds in one TypeScript project, and nothing shows while it runs.
2. **Too much output.** In about half of 284 recorded check commands, the agent cut the output with `tail` or `grep`, or sent it to a file.
3. **Reruns to see what was cut off.** In 43 replayed agent tickets, 6 checks appear to have been run again on unchanged code for this reason, about 10 minutes in total.
4. **Repeated work, and no step times.** ESLint runs twice when the project has a suppressions file. Python's Ruff and basedpyright always run again to look for stale entries, even with empty baselines. The check records no times, so nobody can see which step is slow.

## Solution

The check prints one line per step as the step finishes, with its time. A failing step also shows what is needed to fix it. The full output always goes to the check log.

A passing check looks like this (times are examples):

```text
passed   .numenor/ is up to date (0.1 s)
passed   prettier --check (7.2 s)
passed   eslint (28.4 s)
...
skipped  loosening guard (on the base branch)

Finished in 3 min 12 s.
All 10 steps passed, 1 skipped.
Full output: node_modules/.cache/numenor/check.log
```

ESLint runs once. In a Python project, a tool runs again only when its baseline has entries. Every step still runs, so a pass means the same as before.

## User Stories

1. As an agent, I want a passing check to print a few lines, so that it doesn't fill my context.
2. As an agent, I want a failing step to show its errors directly, so that I can fix them without a second command.
3. As an agent, I want the path of the full output, so that I can search it instead of running the check again.
4. As an agent, I want only the violations the baseline does not cover, so that I don't fix old debt by mistake.
5. As an agent, I want Númenor's own explanations in full, so that I know which command or change fixes a failure.
6. As a maintainer, I want each step's result as soon as it finishes, so that I know the check is working.
7. As a maintainer at a terminal, I want to see which step is running, so that I know what I am waiting for.
8. As a maintainer, I want each step's time and the total, so that I can see what is slow.
9. As a maintainer, I want failed steps listed again at the end, so that I don't scroll to find them.
10. As a maintainer, I want `--verbose`, so that I can see everything in the terminal or in a CI job.
11. As a maintainer, I want warnings from passing steps kept in the log, so that they are hidden but not lost.
12. As a maintainer, I want an interrupted check to leave the output of its finished steps in the log, so that I can still read them.
13. As a maintainer, I want the check to work when the log cannot be written, so that a read-only folder doesn't fail my build.
14. As a maintainer of a TypeScript project, I want ESLint to run once, so that the check is shorter.
15. As a maintainer of a Python project with empty baselines, I want each tool to run once, so that the check is shorter.
16. As a maintainer of a project with baselines, I want stale entries to fail the check as they do today, so that the ratchet still holds.
17. As a maintainer adopting the kit, I want `numenor init` to show the same step lines, so that I can follow its check too.
18. As a maintainer, I want the same output for people, agents and CI, so that a result can be reproduced by running the same command.
19. As a maintainer, I want a pass to mean that every step ran, except those reported as skipped, so that I can trust it.

## Implementation Decisions

### Printing as the check runs

- The check engine reports each event (step started, step finished, final summary) to a reporter instead of collecting lines for the end. The reporter decides what is printed and what goes to the log. `check` and `init` use the same one.
- Output, whether it is a terminal, and the clock become ports, so the core still imports no adapter. Their real versions live in the adapters.
- Tools still run one at a time and block the process. A step's line must therefore be written out before the next tool starts.
- The "running" line appears only when standard output is a terminal, and the step's result replaces it. It has no moving timer.
- Step names, their order, the exit codes and the wording of the "All N steps passed, K skipped." line do not change. The "Summary:" list goes away, because the step lines replace it. When steps fail, their names and short details are listed at the end.
- Every step has a time, including the ones that run no tool.

### What a failing step prints

- The last 100 lines of the tool's output: standard output, then standard error, counted together. If lines were left out, a line says how many.
- Númenor's own explanations, in full and outside the 100-line limit.
- When Númenor itself compares the result with a baseline (`tsc`, and Java's compile and Checkstyle steps), it prints the tool's own message for each file and rule the baseline does not cover, instead of the last 100 lines. This includes the indented lines that continue a `tsc` message. All identical violations are printed, because the new one cannot be told apart.
- If such a step fails without any uncovered violation, for example because the tool crashed, it prints the last 100 lines.
- Java's format step lists the uncovered files, as it does today. NullAway findings are never baselined, so all of them are printed.
- ESLint, Ruff and basedpyright apply their baselines themselves, so their output already leaves out covered violations. They follow the 100-line rule.

### The check log

- The path is `node_modules/.cache/numenor/check.log` in the project folder. Missing folders are created.
- It holds each step's command, full output, result and time, whatever the check printed.
- A new check replaces it at the start and adds to it after each step. A check that stops before its first step, for example because the project has not adopted the kit, leaves the old log alone.
- If the log cannot be written, the check warns once, prints failing steps in full and leaves out the log's path. The exit code does not change.
- `init` does not count the log among the files it wrote. Otherwise it would warn that git ignores the log and offer to undo it.

### Options

- `numenor check --verbose` prints what the log gets, as each step finishes, and still writes the log. With the `check` script it is `npm run check -- --verbose`.
- `numenor check` refuses any other option with exit code 1. Today it ignores them, so a misspelled `--verbose` would go unnoticed.
- There is no option to skip tests, and no detection of agents or CI.

### Running tools once

- **ESLint:** when the project has a suppressions file, the lint step runs ESLint once with `--prune-suppressions` on a temporary copy. New violations fail the lint step. Entries missing from the copy afterwards are stale and fail the lint baseline step. The project's own file is never changed, and the copy is always removed. Without a suppressions file, ESLint runs as it does today.
- **Python:** Ruff lint, Ruff format and basedpyright each run again only when their own baseline has entries. The temporary Ruff config is written only when one of the two Ruff runs needs it.
- Stale entries are looked for one baseline at a time, so each baseline step has its own time. If a tool cannot be run, only its own baseline step reports "could not be measured".
- `numenor baseline --shrink`, `numenor upgrade` and the baselines `init` records keep measuring as they do today.

### Where the changes go

- `src/core/ports.ts`: the new ports for output, terminal and clock. Their real versions go in `src/adapters/`, and `src/entrypoints/main.ts` and `src/entrypoints/cli.ts` connect them.
- `src/core/check.ts`: the check engine, `check` and `runCheckSteps`. The reporter and the log writer are new modules in `src/core/`.
- `src/core/cli.ts`: the options of `numenor check` and the usage text.
- `src/core/failure-detail.ts`: the 100-line limit for the check. `baseline`, `init` and `upgrade` also use this module for their own errors, and those keep their current length.
- `src/core/languages/language.ts`: the `Language` interface, where judging a step and finding stale entries change for all three languages.
- `src/core/languages/typescript/` (`index.ts`, `baselines.ts`), `src/core/languages/python/` (`index.ts`, `ratchet.ts`) and `src/core/languages/java/` (`check.ts`, `baselines.ts`): what each language prints for uncovered violations, and running tools once.
- `init.ts` in each language folder, with `src/core/init-support.ts` and `src/core/init-undo.ts`: the check at the end of `init`.
- `README.md` and `kit/guidance-section.md`: the documents below.

### Documents

- The README describes the new output, the log and `--verbose`.
- The kit's guidance section tells agents not to cut the check's output, and to read the log when they need more. Existing projects keep their current section unless they change it.

## Testing Decisions

- A good test runs the command and looks only at what a user can see: the printed text, the exit code, the log and the project's files. It does not test the reporter's internals.
- The main seam is the existing one: `main` with replaced ports, on a throwaway adopted project with replayed or faked tool output. The new ports are replaced the same way, with a fixed clock so that times are exact. The existing check tests for the three languages are the model.
- Tests cover, for the shared engine:
  - a passing check, a failing check and one with a skipped step, with their exact lines;
  - a step's line being printed before the next tool starts;
  - the "running" line in a terminal, and its absence elsewhere;
  - output of 100 lines and of 101 lines;
  - warnings from a passing step appearing only in the log;
  - the log being complete, replaced by the next check, and holding the finished steps when a check stops halfway;
  - a log that cannot be written, on a passing and on a failing check;
  - `--verbose`, and an unknown option.
- Tests cover, for each language:
  - an uncovered violation next to a covered one, where only the uncovered one is printed;
  - several identical violations, all printed;
  - a tool that crashes;
  - the exact list of commands run, with and without baseline entries.
- For ESLint: a new violation and a stale entry in the same run fail their own steps, and the suppressions file is unchanged.
- For `init`: it prints the step lines and writes the log, and neither its warnings nor its undo commands mention the log.
- The opt-in real-tools tests cover the single ESLint run, because its behaviour comes from ESLint itself.
- Tool output in tests comes from real runs. Python's is in `test/fixtures/captured/`, made by `npm run fixtures -- <project>`. Java's is in `test/fixtures/java/captured/`, and TypeScript's is in `test/fixtures/typescript-tools.json`. New output is captured from the real tool on a throwaway project, not written by hand.
- The "running" line is also checked by eye in a real terminal, once, before the release.
- Existing tests that expect the full output on a passing check are changed to look in the log.

## Release and Upgrades

- It ships as 0.5.0, a minor version, because it adds new behaviour. A person releases it, following `docs/releasing.md`, after all the other tickets are merged.
- Before the release, the opt-in real-tools tests pass for the three languages.
- Projects get it through `numenor upgrade`. A project that wants the full output in CI adds `--verbose` to its CI command.
- After the release, one TypeScript project with a suppressions file upgrades first, and its check time is compared with the 156-second median.

## Out of Scope

- Running steps in parallel, skipping the project's tests, and reusing an earlier passing check.
- An opt-in `--quiet`, and different output for agents or CI.
- Never running a tool twice in Python projects that have baseline entries.
- Whether Java's later steps compile a second time. The step times will show it, and it becomes its own idea if it matters.
- How often anyone runs the check.
- Whether a project's tests are useful, which is idea [numenor#67](https://github.com/FredericoGon/numenor/issues/67).

## Further Notes

- **Expected gain.** One ESLint run took 28 and 48 seconds in the measured TypeScript project, on a busy machine. The second run was not timed on its own, but probably costs about the same. The tests took about 144 seconds and are not made faster.
- **Interrupted steps.** The log is written after each step, not during it. A check stopped in the middle of the tests loses the output of the tests, but keeps the earlier steps.
- **Noisy tools.** Standard error comes after standard output, so a tool that writes more than 100 lines to standard error can push its real errors out of what is printed. They are still in the log.
