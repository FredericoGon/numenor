# Númenor 0.5.1: small fixes after the first upgrade to 0.5.0

**Status:** planned

From idea [numenor#89](https://github.com/FredericoGon/numenor/issues/89).

## Problem Statement

The first upgrade of a TypeScript project to 0.5.0 went well, but showed four small problems (findings in the Comments of `.scratch/quieter-check/issues/14-*.md`):

1. **`numenor upgrade` changes baseline files without saying so.** ESLint rewrites `eslint-suppressions.json` in its own style, without a final newline, and the summary does not list the file. No language's summary lists the baseline files it changed.
2. **The loosening guard gives the wrong advice on a mixed branch.** Once a branch that upgrades Númenor also changes any other file, the guard lists every `.numenor/` edit as a loosening and says to undo them. It never says that an upgrade needs a branch of its own.
3. **The check log's path does not always resolve.** In a project in a subfolder, it is printed relative to that subfolder, so it fails from the repository root.
4. **npm's own notices appear in failed steps.** `npm notice run` lines sit among the output that explains the failure.

## Solution

1. After `init` and `upgrade`, `eslint-suppressions.json` has Númenor's standard layout, with a final newline. In all three languages, `upgrade` lists each baseline file whose content changed, under a heading of its own, because those files belong to the project and are not kit-owned.
2. On a mixed branch the guard still fails, but explains. It says that the branch moves Númenor from one version to another and also changes other files, names a few of them, and says to put the upgrade on its own branch and merge that first. The `.numenor/` edits shrink to one line, and every other loosening is still listed.
3. When the project is in a subfolder, the check prints the log's full path. A project at the repository root keeps the short path.
4. `npm notice run` lines are left out of a failed step's printed output. The check log and `--verbose` keep them.

Then 0.5.1 is released. It is a patch version: every change is a fix.

## Decisions

- **The guard does not exempt the upgrade's edits on a mixed branch.** It could not tell a baseline that grew because of the new version from one that grew because of the branch's own code. Only the printed text changes: what passes, what `approve-loosening` records and the approval's fingerprint stay the same.
- **The log's full path, not the path from the repository root.** Agents mostly use that line to open the log, so it has to work from any folder. The cost is that pasted output from a subfolder project shows where the repository is on that machine.
- **The notices are filtered when printing, not switched off in npm.** A lower npm log level is passed on to the npm commands that a project's own tests run, and could change their output.

## Testing

The existing tests with fake tools cover each fix, at the command's output and the files it leaves. The real-tools tests run before the release.

## Out of scope

- The notices npm prints for the outer `npm run check`: they appear before Númenor starts.
- Tests that would catch a real bug (numenor#67), which needs its own design.
- The CI job (ticket 13 of `java-preset`).
