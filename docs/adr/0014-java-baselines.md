# Java baselines: Númenor-owned counts read from each tool's report, `@NullMarked` packages and legacy files

**Status:** accepted (2026-12-14).

**Update (2026-12-15):** after running the tools (ticket 02 of the Java preset): the list of unformatted files comes from `spotless:apply` on a copy of the project, so `ratchetFrom` is not needed; NullAway findings are never baselined.

The ratchet (ADR 0003) needs a baseline per check, and that stale entries fail. None of Spotless, Checkstyle or Error Prone has a baseline. SpotBugs and ArchUnit's `FreezingArchRule` do, but a fixed violation is dropped without failing, which is the opposite of the ratchet (research §8). So, as ADR 0010 did for `tsc`:

- **Format**: the files Spotless would change at adoption, in `.numenor-baseline/format.json`. The check fails on a failing file not in it, and on a listed file that is now clean. This can be most files, because of import order alone: it stays a plain list, paid down by running `spotless:apply` on files as they are touched or in a dedicated commit.
- **Lint** (Checkstyle and Error Prone): `.numenor-baseline/lint.json`, the count of each rule per file, read from Checkstyle's XML report (`target/checkstyle-result.xml`) and Error Prone's `[CheckName]` compiler diagnostics, whose position is `[line,col]` or only `[line]`. A higher count fails; a lower one is stale and fails until `numenor baseline --shrink`.
- **Types and nulls**: `javac` errors are not baselined (a project that compiles keeps compiling). Nullness is baselined by structure: only `@NullMarked` packages are checked, new code lives in the three layers and each is marked, legacy is unmarked. A `[NullAway]` finding is therefore always a failure and never enters `lint.json`. A layer package without `@NullMarked` fails the check (ADR 0013), and removing one is a loosening.
- **Architecture**: legacy source files in `numenor.json`, as for TypeScript. At adoption that is usually every existing file. The ArchUnit rules are not frozen.

`spotless:check` cannot supply the format list: it writes no report, and with many failing files it prints only how many more there are. So the kit copies the project folder without `target/`, commits the copy in a throwaway git repository, runs `spotless:apply` there and reads the changed files from git. The project's own files are never rewritten.

## Suppressions

Every `@SuppressWarnings`, including `unchecked`, `rawtypes` and `deprecation`, and every other suppression marker is a loosening a human approves. A suppression may carry a one-line comment saying why: that is the kind of comment the principles page welcomes. The ADR that approves the loosening records the reason as well. Suppressions that exist at adoption are not baselined, because only added ones count.

## Considered options

- **Tool-native baselines where they exist** (SpotBugs `-excludeBugs`, `freeze`): rejected; no stale-entry failure, and a different mechanism per tool.
- **`@SuppressWarnings` on every offending line**: rejected, as ADR 0003 rejected `--add-noqa`.
- **`-XepExcludedPaths` for legacy files**: rejected; it switches every check off for a file, so new violations in it pass.
- **Spotless `ratchetFrom` for format**: rejected; it has no stale entry, checks nothing on the base branch itself, and fails in a shallow clone or one without the branch it names.
- **Allow `unchecked`, `rawtypes` and `deprecation` without approval**: rejected; consistent with TypeScript, where every `eslint-disable` counts.

## Decision

As above.
