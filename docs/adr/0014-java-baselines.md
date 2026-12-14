# Java baselines: Númenor-owned counts read from each tool's report, `@NullMarked` packages and legacy files

**Status:** accepted (2026-12-14).

The ratchet (ADR 0003) needs a baseline per check, and that stale entries fail. None of Spotless, Checkstyle or Error Prone has a baseline. SpotBugs and ArchUnit's `FreezingArchRule` do, but a fixed violation is dropped without failing, which is the opposite of the ratchet (research §8). So, as ADR 0010 did for `tsc`:

- **Format**: the files Spotless would change at adoption, in `.numenor-baseline/format.json`. The check fails on a failing file not in it, and on a listed file that is now clean. This can be most files, because of import order alone: it stays a plain list, paid down by running `spotless:apply` on files as they are touched or in a dedicated commit.
- **Lint** (Checkstyle and Error Prone): `.numenor-baseline/lint.json`, the count of each rule per file, read from Checkstyle's XML report and Error Prone's `[CheckName]` compiler diagnostics. A higher count fails; a lower one is stale and fails until `numenor baseline --shrink`.
- **Types and nulls**: `javac` errors are not baselined (a project that compiles keeps compiling). Nullness is baselined by structure: only `@NullMarked` packages are checked, new code lives in the three layers and each is marked, legacy is unmarked. Removing a `@NullMarked` from a layer package is a loosening.
- **Architecture**: legacy source files in `numenor.json`, as for TypeScript. At adoption that is usually every existing file. The ArchUnit rules are not frozen.

Reading Spotless's file list and the compiler output is the least certain part: neither is a machine-readable report that I could confirm **(not verified)**. The first ticket of the baselines work depends on the spike (ticket 02); if Spotless's output cannot be parsed reliably, the fallback is Spotless's `ratchetFrom` for format only (files changed since the base branch must be formatted).

## Suppressions

Every `@SuppressWarnings`, including `unchecked`, `rawtypes` and `deprecation`, and every other suppression marker is a loosening a human approves. A suppression may carry a one-line comment saying why: that is the kind of comment the principles page welcomes. The ADR that approves the loosening records the reason as well. Suppressions that exist at adoption are not baselined, because only added ones count.

## Considered options

- **Tool-native baselines where they exist** (SpotBugs `-excludeBugs`, `freeze`): rejected; no stale-entry failure, and a different mechanism per tool.
- **`@SuppressWarnings` on every offending line**: rejected, as ADR 0003 rejected `--add-noqa`.
- **`-XepExcludedPaths` for legacy files**: rejected; it switches every check off for a file, so new violations in it pass.
- **Spotless `ratchetFrom` for format**: kept as the fallback only; it has no stale entry and checks nothing on the base branch itself.
- **Allow `unchecked`, `rawtypes` and `deprecation` without approval**: rejected; consistent with TypeScript, where every `eslint-disable` counts.

## Decision

As above.
