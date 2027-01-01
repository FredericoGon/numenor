# Númenor 0.4.0: the Java preset

**Status:** planned, revised after the grilling session and again after ticket 02 ran the tools (2026-12-15). Decisions: ADRs 0012 to 0015. Design and layout: `design.md`. Research: `docs/research/java-standards.md`.

## Problem Statement

Númenor adopts Python and TypeScript projects. A Java project gets none of its checks, baselines or kit pages. The core also chooses the language with two-way branches (`settings.language === "typescript" ? … : …`) in about twelve places, whose `else` is Python, so a third language cannot be added safely until each language sits behind one seam.

## Solution

`numenor init --java --pattern hexagonal --package <base package> [--base-branch <name>]` adopts a single-module Maven project, and every other command (`check`, `upgrade`, `baseline`, `approve-loosening`) works on it as on the other two languages.

- **Seam first** (ticket 01): a `Language` interface with one implementation per language, chosen from a registry by `settings.language`, with no default branch. Python and TypeScript move behind it with no behaviour change.
- **Principle**: the preset constrains the tools it runs, never the project's own dependencies or build (parent pom, Spring Boot, JUnit 5 or 6, Lombok, MapStruct, the compile target).
- **Tools** (ADR 0013): Spotless with google-java-format in AOSP style, 100 columns; Error Prone with its default checks and NullAway in `OnlyNullMarked` mode, every Error Prone finding counted by the ratchet and any NullAway finding a failure; Checkstyle with a kit-owned config (naming, Javadoc on the public surface of the layers, size limits); the project's own tests. `init` refuses a build JDK older than 21, with the reason (Error Prone's limit).
- **Build integration** (ADR 0012): Maven, with `mvn` from the path or the project's own `mvnw` (none is created). The kit's plugin versions and configuration are a `numenor` profile in `pom.xml` between Númenor markers, never active by default, edited in the pom's own indentation and keeping its comments; `numenor check` runs each step with `-Pnumenor`. Error Prone's JDK flags are `-J` compiler arguments in the profile, with the compiler forked. `init` refuses a multi-module reactor or a pom it cannot place the region in, a project without a direct JSpecify dependency on its compile classpath, and one with Lombok or MapStruct's processor only on the classpath. The check runs locally and in agent sessions; a CI with its own fixed Maven command does not run it (a CI job is ticket 13).
- **Kit-owned files** (ADR 0002): `.numenor/` holds `checkstyle.xml`, the Error Prone flags, the generated `NumenorArchitectureTest.java` (architecture, ADR 0015), `versions.json`, `README.md` and the kit pages; the marked region of `pom.xml` is kit-owned too. A project has a minimal `package.json` with `"check": "numenor check"`, as Python projects do.
- **Baselines** (ADR 0014): `.numenor-baseline/format.json` and `lint.json` (counts per file and rule, read from the tools' output; NullAway findings are never in it); nullness by `@NullMarked` layer packages; legacy source files in `numenor.json`.
- **Loosening**: kit-owned files or the marked pom region changed, a baseline grown, a layer's `@NullMarked` removed, or a `.java` file gaining `@SuppressWarnings` (any), `@SuppressFBWarnings`, `@NullUnmarked`, `@Generated`, `// NOPMD`, `// CHECKSTYLE:` or `// spotless:off`; or a compiler setting added to `pom.xml` or a parent pom in the repository that hides warnings (`-nowarn`, `<showWarnings>`, or `combine.self` in an execution).
- **Pattern** (ADR 0015): `core`, `adapters.<system>` and `entrypoints` packages under the base package, with fixed names, each with a `package-info.java` marked `@NullMarked`; every existing source file outside them becomes a legacy module. The ArchUnit rules, part of the architecture side of the kit and not of the Java page, are generated from `numenor.json`: direction, a core that does not depend on persistence, web, HTTP clients, the filesystem or framework behaviour (a category denylist that allows `java.net.URI` and `java.io.Serializable`), independent adapters, no cycles, and a core that does not depend on legacy code. A project's own architecture tests are left alone.
- **Kit page**: `java.md` (judgement only, no ArchUnit), plus one added line in the shared hexagonal page that names the Java packages and ArchUnit, within the context budget.

0.4.0 is then released, and a pilot adopts it.

## User Stories

1. As a maintainer of a Java project, I want `numenor init --java` to adopt the kit, so that my project gets the same checks and standards as a Python or TypeScript one.
2. As a maintainer on a JDK older than 21, or with a multi-module build, I want `init` to refuse with the reason, so that I do not adopt a check that cannot run.
3. As a maintainer, I want the kit's plugin versions in one marked region of `pom.xml` and its configs in `.numenor/`, so that each rule is visible and my own `mvn package` is not changed.
4. As a maintainer, I want `npm run check` to run the format check, the compile with Error Prone and NullAway, Checkstyle, the layer rules and my own tests, so that one command says whether a change is done.
5. As a maintainer, I want existing format and lint violations baselined at adoption, so that adoption changes no code and the check passes at once.
6. As a maintainer, I want a stale baseline entry to fail the check, so that a fixed file cannot regress unnoticed.
7. As an architect, I want the layer rules enforced on every new class, so that the core cannot reach a framework, the filesystem or an adapter.
8. As a maintainer, I want a new `@SuppressWarnings` or a removed `@NullMarked` to fail the check until I approve it, so that an agent cannot silence a violation on its own.
9. As a maintainer, I want existing classes outside the layers listed as legacy modules, so that only new files must sit in a layer.
10. As a maintainer, I want `numenor upgrade` to move a Java project to a new kit version and baseline what the new version finds, so that upgrading never turns the check red.
11. As a maintainer, I want `numenor baseline --report` to list my Java debt.
12. As an agent, I want a short Java page with the judgement calls the tools cannot check.

## Implementation Decisions

### Language seam (ticket 01)

- `Language` interface (see `design.md` §1): parse settings, generate kit files, list the check steps, measure and shrink baselines, record baselines, report debt, find loosenings, check module placement, describe the layers, and run `init` and `upgrade`.
- `Settings` is a discriminated union over `language`; an unknown language is an error. `Ports` offers `kit(language)` in place of one accessor per language.
- The shared engine keeps the ratchet, the placement and stale-entry reporting, the loosening guard's fingerprint and approval, and the debt report's layout.
- Python and TypeScript tests pass unchanged: that is the acceptance test.

### `numenor.json` for Java

`{"version": 1, "language": "java", "pattern": "hexagonal", "package": "com.myapp", "buildTool": "maven", "baseBranch": "...", "legacyModules": [...]}`. `legacyModules` are source file paths relative to the project folder (`src/main/java/com/myapp/Old.java`). The layers are always under `src/main/java/<package as path>/`.

### `init --java`

Refuses, writing nothing: outside a git repository, with uncommitted tracked changes other than the kit's own install (`package.json` and `package-lock.json`), without `pom.xml` in the folder, without `mvn` on the path or a `mvnw` in the project, with a multi-module pom (`<modules>`), when the build JDK (as Maven runs it) is below 21, without JUnit Jupiter among the dependencies, without a direct `org.jspecify:jspecify` dependency with `compile` or `provided` scope (the message holds the exact dependency to add), with Lombok or MapStruct's processor among the dependencies and no `<annotationProcessorPaths>` in `pom.xml` (the message says to configure it first), or with `numenor.json` already present. Both dependencies are read from one `dependency:tree` call. JUnit Jupiter may be transitive. Lombok and MapStruct are otherwise accepted. Writes `.numenor/`, the marked profile, `package.json`, `numenor.json`, the layer packages with `package-info.java`; records the baselines; writes guidance, the standards page and the adoption ADR; runs the check at the end.

### Presets

- Spotless: google-java-format `AOSP` style, 100 columns; bound to no phase of the project's build.
- Error Prone: its default checks, nothing extra; NullAway `OnlyNullMarked`; generated sources excluded; the flags `-XDaddTypeAnnotationsToSymbol=true`, `-XepAllErrorsAsWarnings` and `-Xmaxwarns 10000` (ADR 0013).
- Checkstyle: naming, Javadoc on public types and on the methods of the core's ports and use cases, cyclomatic complexity 12, 6 parameters, 80-line methods (the TypeScript preset's limits), no filter that lets code comments suppress a finding, `target/generated-sources` excluded by a file filter, no rule about comments in code.
- ArchUnit (the architecture side, ADR 0015): the five rule groups, generated from `numenor.json`, tagged `numenor-architecture`, importing production classes only, each passing on an empty layer.

### Check steps (Java)

`.numenor/` and pom-region integrity; the format check; `clean test-compile` with the Error Prone profile; `checkstyle:check`; the layer rules; the project's tests; a `@NullMarked` `package-info.java` in every layer package; the stale-entry checks; module placement; the loosening guard. The format check compares the files `spotless:apply` changes in a copy of the project with the baseline (ADR 0014). After the last Maven step, pass or fail, the check deletes the compiled `NumenorArchitectureTest.class` (ADR 0012).

### Version

New behaviour, so by `docs/releasing.md` this is 0.4.0.

## Testing Decisions

As before: core logic through the core's interface with in-memory fakes; commands end to end against throwaway git repositories with replayed tool output (fixtures captured from the real tools in ticket 02, added to `test/fixtures/java/`, built from generic projects that cover the shapes the kit must support: a root project and a subfolder project, tab and space indentation, Lombok with MapStruct, a generated-sources folder, an existing ArchUnit dependency); the opt-in real end-to-end test (`NUMENOR_E2E=1`) gains a Java project with a real JDK 21 and Maven: `init`, `check`, a new violation, a layer violation, a grown baseline, a suppression, `approve-loosening`.

## Out of Scope

- Gradle (a later second build tool behind the same step interface), multi-module Maven builds, Kotlin and other JVM languages.
- Requiring any particular JUnit, Spring Boot or Lombok version of the project.
- SpotBugs and PMD (ADR 0013), NullAway's JSpecify mode.
- Choosing the project's test framework or version.
- Mapping a project's existing packages onto the layers, and absorbing a project's own ArchUnit test into the kit's.
- A CI job for the check (ticket 13, decided against: ADR 0012).
- Creating a Maven wrapper.
- Git hooks and CI templates.

## Further Notes

- This repo is public: tickets, fixtures and examples use generic names (`myapp`, `com.myapp`).
- Assumptions that shaped the spec: a project may have a parent pom it cannot change, tabs or spaces in its pom, a CI it does not control, and a base branch other than the default one.
- Nothing in the research was run when it was written. Ticket 02 then ran the tools; its findings, and the nine changes to the ADRs, this spec, the design and the tickets that followed from them, are in its Comments.
