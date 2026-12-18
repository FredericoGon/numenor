# Númenor 0.4.1: fixes from the first two Java adoptions

**Status:** planned

## Problem Statement

The Java preset was adopted in two real projects with 0.4.0 (findings in `.scratch/java-preset/issues/11-*.md` and `12-*.md`). Both adopted, but they showed six problems:

1. **Error Prone crashes on a Lombok `@NonNull` constructor parameter.** Error Prone 2.53.0's `StringConcatToTextBlock` throws `NoSuchElementException` on the null-check Lombok generates, which has no source position. It is a crash, not a finding, so `-XepAllErrorsAsWarnings` does not help: the compile, and so `init`, stops. One project had to change its own code to adopt.
2. **A failed Maven step hides Maven's error.** Failure details use `(run.stderr || run.stdout)`. Maven prints its `[ERROR]` lines to stdout, and when `JAVA_TOOL_OPTIONS` is set the JVM prints `Picked up ...` to stderr, so the detail is that one line.
3. **A skipped step is listed as passed.** A step skipped by `skipStep` prints `passed (<reason>)`, and the summary marks it and a skipped loosening guard `passed`.
4. **A failed `init` leaves a half-written adoption** and gives no way back.
5. **Files `init` writes may be git-ignored or outside the project.** In one project `package.json` was ignored; in the subfolder project the guidance section went to an ignored instructions file at the repository root. `init` said nothing.
6. **`init`'s summary mixes new files with edited ones,** so a maintainer cannot see which of their own files changed.

## Solution

1. The kit's Error Prone flags turn off `StringConcatToTextBlock`, and the existing projects get the change through `numenor upgrade`.
2. A failed tool step's detail shows Maven's `[ERROR]` lines from stdout, or the last lines of output when there are none, never just the stderr preamble. The same rule for every `(stderr || stdout)` site.
3. A skipped step or guard is printed and summarised as `skipped`, not `passed`. It does not fail the check, and the summary line counts it apart (`11 passed, 1 skipped`).
4. When `init` fails after it has written files, it prints the exact commands that undo it. `init` already refuses to start on uncommitted changes, so the undo is restoring the edited tracked files and deleting the new ones.
5. `init` warns about each file it wrote that git ignores, and in a subfolder about each file outside the project folder.
6. `init`'s summary lists new files and edited existing files separately.

Then 0.4.1 is released and both Java projects upgrade to it.

## Out of scope

A quieter or faster check (skipping the tests, less Maven output, the 2–4 minute run) needs design first: an idea issue for `/grill-with-docs`, not a ticket here. The CI job is ticket 13 of `java-preset`.
