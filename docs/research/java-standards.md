# Java code-quality standards: back ends, command-line tools and libraries

Researched 2026-12-14 from primary sources only (the tools' own docs and repos, and the Maven Central metadata of each artifact). Every claim carries its source inline. Lines marked **(synthesis)** are my recommendation built from the sourced facts, not a statement any single source makes. Lines marked **(not verified)** come from general knowledge or a page I could not read, and need a spike before anything depends on them.

**Verified for the Maven preset (2026-12-15, ticket 02 spike).** Originally written with no JDK on the machine; the Maven preset items below (Spotless, Error Prone, NullAway, Checkstyle, ArchUnit, Surefire, Lombok/MapStruct, Spring Boot 3.5 / JUnit 5 and Spring Boot 4.2 / JUnit 6) were run and verified on OpenJDK 21.0.13 and Maven 3.10.0. Gradle, SpotBugs, the LTS list, and Checkstyle's `google_checks.xml` remain unverified (out of scope for the Maven spike).

Versions as of 2026-12-14 (`https://repo.maven.apache.org/maven2/<group>/<artifact>/maven-metadata.xml`, `lastUpdated`): Spotless Maven plugin 3.12.0 (2026-11-21), google-java-format 2.0.0 (2026-10-30), Error Prone 2.53.0 (2026-11-18), NullAway 0.14.4 (2026-11-16), ArchUnit 1.5.1 (2026-09-25), Checkstyle 14.5.0 (2026-11-29), SpotBugs 4.10.5 (2026-10-12), PMD 7.30.0 (2026-11-27), JUnit Jupiter 6.2.0-M1 (2026-11-27; latest release 6.1.3). Build tools (https://maven.apache.org/download.cgi, https://gradle.org/releases/): Maven 3.10.3 stable and 4.0.0-rc-7 (a release candidate, "NOT safe for production use"), Gradle 9.9.4 (2026-12-10).

---

## Summary: recommended baseline for a Java back end, CLI or library

**The main constraint:** the tools disagree on the JDK they need, and the strictest sets the floor. Error Prone "must be run on JDK 21 or newer"; older JDKs need older Error Prone (2.42.0 for JDK 17, 2.31.0 for JDK 11) (https://errorprone.info/docs/installation). Spotless needs Maven or Gradle running on JRE 17+ (https://github.com/diffplug/spotless/tree/main/plugin-maven). JUnit 6 needs Java 17 (https://docs.junit.org/current/overview.html). **(synthesis)** Require JDK 21 to run the check. A project can still compile to an older target with `--release`, which Error Prone supports (same install page).

| Concern | Recommendation | Source |
|---|---|---|
| Build tool | Maven first, through the project's Maven Wrapper (`./mvnw`). Gradle second. See §1. | https://maven.apache.org/wrapper/, https://docs.gradle.org/current/userguide/compatibility.html |
| Formatter | Spotless with google-java-format (`<style>GOOGLE</style>`). Spotless owns the check and apply commands; google-java-format is the engine. | https://github.com/diffplug/spotless/tree/main/plugin-maven |
| Bug patterns | Error Prone as a `javac` plugin, with its warnings that matter raised to errors. SpotBugs and PMD overlap it; leave them to the project. | https://errorprone.info/docs/installation, https://errorprone.info/docs/flags |
| Null safety | JSpecify annotations (`@NullMarked`, `@Nullable`) checked by NullAway, in `OnlyNullMarked` mode, so only `@NullMarked` packages are checked. | https://jspecify.dev/docs/user-guide/, https://github.com/uber/NullAway |
| Style and size limits | Checkstyle with a Númenor-owned config (naming, Javadoc, size limits as a backstop). Not the formatter's job. | https://maven.apache.org/plugins/maven-checkstyle-plugin/check-mojo.html |
| Architecture rules | ArchUnit rules, run as JUnit tests: `layeredArchitecture()` plus dependency rules for the three layers. See §6. | https://www.archunit.org/userguide/html/000_Index.html |
| Tests | JUnit Jupiter, whatever the project already uses (5.14 or 6.x). The kit does not choose the version. See §5. | https://docs.junit.org/current/overview.html |
| Baseline | None of Spotless, Checkstyle, PMD or Error Prone has a real one. Númenor keeps its own, read from each tool's report. See §8. | §8 |

---

## Python and TypeScript to Java mapping

| Python / TypeScript preset | Java equivalent | Source |
|---|---|---|
| Ruff format / Prettier | Spotless + google-java-format | https://github.com/diffplug/spotless/tree/main/plugin-maven |
| Ruff lint / typescript-eslint | Error Prone + Checkstyle | https://errorprone.info/, https://checkstyle.org/ |
| basedpyright / `tsc` strict | `javac` with Error Prone and NullAway (Java has static types by default; nullness is the missing part) | https://github.com/uber/NullAway |
| import-linter / dependency-cruiser | ArchUnit | https://www.archunit.org/ |
| pytest / `npm test` | JUnit Jupiter through Surefire | https://docs.junit.org/ |
| `numenor` dependency group / `devDependencies` | Plugin and library versions pinned in a Númenor-owned part of the build file (§1) | §1 |
| `# noqa`, `// eslint-disable` | `@SuppressWarnings("...")`, `@SuppressFBWarnings`, `// NOPMD`, `// CHECKSTYLE:OFF`, `@NullUnmarked` (§7) | §7 |

---

## 1. Build tool and how the Node-based check drives it

**Facts**
- Númenor is an npm package, and its Python projects already carry a minimal `package.json` with a `check` script (see `src/core/init.ts`). A Java project would do the same: a `package.json` holding only `numenor` and `"check": "numenor check"`. **(synthesis)**
- Maven Wrapper adds `mvnw`, `mvnw.cmd` and `.mvn/wrapper/maven-wrapper.properties`; `mvn wrapper:wrapper` creates them, and the wrapper downloads the pinned Maven on first use (https://maven.apache.org/wrapper/). The page does not say to commit them; in practice they ship with the project.
- Maven 3.10.3 is the stable line and needs JDK 8+; Maven 4 is a release candidate needing JDK 17+ (https://maven.apache.org/download.cgi). Gradle 9.x needs JDK 17 to 27 to run, and Gradle 9.9.x supports up to JDK 27 (https://docs.gradle.org/current/userguide/compatibility.html).
- Every Maven plugin used here runs from one goal that binds to `verify` by default: `spotless:check` ("By default, spotless:check is bound to verify maven phase"), `checkstyle:check` and `pmd:check` (https://github.com/diffplug/spotless/tree/main/plugin-maven, https://maven.apache.org/plugins/maven-checkstyle-plugin/check-mojo.html, https://maven.apache.org/plugins/maven-pmd-plugin/check-mojo.html). Each can also be run alone: `mvn checkstyle:check`.
- Error Prone is not a plugin goal. It is `maven-compiler-plugin` configuration: `-XDcompilePolicy=simple`, `-XDaddTypeAnnotationsToSymbol=true` (required by Error Prone 2.53.0 on JDK 21 — observed `InvalidCommandLineOptionException` without it), `--should-stop=ifError=FLOW`, `-Xplugin:ErrorProne`, plus `error_prone_core` in `annotationProcessorPaths`. Once `annotationProcessorPaths` is set, processors are no longer found on the regular classpath (verified: a project with Lombok only in `<dependencies>` and no `<annotationProcessorPaths>` fails to compile under the profile). On JDK 16+ the compiler needs eight `--add-exports` and two `--add-opens` flags, in `.mvn/jvm.config` or as `-J--...` compiler arguments when the compiler forks (https://errorprone.info/docs/installation; `-J` with `<fork>true</fork>` verified with no `.mvn/jvm.config`). The Gradle plugin is an outside contribution (`tbroyer/gradle-errorprone-plugin`, same page).
- Gradle's Spotless needs "JRE 17+ and Gradle 7.3 or newer" (https://github.com/diffplug/spotless/tree/main/plugin-gradle).

**The integration problem.** Kit-owned configuration has to reach the build tool, and Java has no `devDependencies` to pin tools in. Three ways:

- **A Maven profile in the project's `pom.xml`**, between Númenor markers, inactive by default and switched on only by `numenor check` (`./mvnw -Pnumenor ...` or `mvn -Pnumenor ...`). It holds the pinned plugin versions and configuration; the config files it points at live in `.numenor/`. Verified on Spring Boot 3.5.16 and 4.2.0 parent poms, with Lombok + MapStruct (`combine.children="append"` on `<compilerArgs>` and `<annotationProcessorPaths>`), tab-indented poms with comments, subfolder projects, and `./mvnw`. This repeats ADR 0010's lesson for `tsconfig`: the project's own build and editor are untouched by checks that its baseline does not know about. It means Númenor edits `pom.xml` text. **(synthesis)**
- **A Gradle init script** (`-I .numenor/numenor.init.gradle`) that applies the plugins to any project, so no build file is edited at all. I believe Gradle supports this but did not verify it, nor that Error Prone's plugin can be applied from one. **(not verified)**
- **A standalone `.numenor/pom.xml`** run with `-f`: rejected here, because it would need the project's whole dependency set to compile, which duplicates the real pom.

**How a step runs.** The process runner already runs `npx`, `npm` and `uv`; it would run `./mvnw` (falling back to `mvn`) with `-B`, `-ntp` and `-Pnumenor`. One Maven invocation per step keeps each failure attributable, at the cost of a JVM start per step. Maven's exit code is non-zero on any failure. **(synthesis)**

## 2. Formatting: Spotless with google-java-format

**Facts**
- Spotless Maven's `googleJavaFormat` step takes `<version>`, `<style>` (`GOOGLE` or `AOSP`), `<reflowLongStrings>`, `<maxLineLength>` (needs google-java-format 2.0.0+), `<formatJavadoc>`, `<reorderImports>` and `<cleanup>` (https://github.com/diffplug/spotless/tree/main/plugin-maven). The page states no default version, so the kit must pin one.
- `mvn spotless:check` prints diffs for the first ~5 failing files (50-line budget) and lists up to `DiffMessageFormatter.MAX_FILES_TO_LIST = 10` additional paths under `Violations also present in:`; once more than 10 overflow files remain (verified with 32 failing files), it truncates the entire overflow list to `Violations also present in 27 other files.` and drops all 27 paths. Spotless writes no machine-readable report (only `target/spotless-index`, a cache of clean files). So `spotless:check` output **cannot** be parsed for a full-repo format baseline. Verified alternative: `spotless:apply` on a copy of the project, then `git diff --name-only`, lists every failing file (32 of 32).
- `ratchetFrom` ("limit format enforcement to just the files changed by this feature branch") takes a git reference such as `main` or `origin/main` (same page). Verified in a repository subfolder: untouched unformatted files on the base branch are skipped, and a newly added or modified unformatted file on a feature branch fails `spotless:check`. The reference must exist in the checkout: `main` fails with `No such reference` when only `origin/main` exists, and `origin/main` fails the same way in a shallow clone of the feature branch.
- Google's Java Style Guide sets a 100-column limit and two-space indentation, which matches the Python preset's line width of 100 (https://google.github.io/styleguide/javaguide.html). It "does not say" google-java-format enforces it; it names the tool only for wrapping long identifiers (same page).
- Alternatives: Checkstyle can check formatting rules but cannot fix them (https://checkstyle.org/). **(synthesis)** One formatter that rewrites, and a linter that does not, avoids two tools arguing.

## 3. Static analysis: Error Prone, SpotBugs, PMD

**Facts**
- Error Prone: `-XepDisableAllChecks` turns every check off, and later flags re-enable chosen ones; `-Xep:<Check>:ERROR|WARN|OFF` sets a severity ("The last flag for a specific check wins"); `-XepExcludedPaths` takes a regular expression over source paths; `-XepDisableWarningsInGeneratedCode` skips `@Generated` classes. The flags page does not document `-Werror` or any baseline (https://errorprone.info/docs/flags).
- SpotBugs analyses bytecode. Its filter file is XML (`FindBugsFilter` with `Match`, `Class`, `Bug`, `Package`, ...), applied with `-exclude` or `-include` (https://spotbugs.readthedocs.io/en/latest/filter.html). The Maven plugin lists `excludeFilterFile`, `includeFilterFile`, `failOnError` (default `true`), `threshold`, `effort`; its `check` goal binds to `verify` and has `maxAllowedViolations` (https://spotbugs.github.io/spotbugs-maven-plugin/spotbugs-mojo.html, https://spotbugs.github.io/spotbugs-maven-plugin/check-mojo.html).
- PMD's Maven `check` goal: `failOnViolation`, `failurePriority`, `maxAllowedViolations` and `excludeFromFailureFile`, "a properties file" listing "classes and rules to be excluded from failures" (https://maven.apache.org/plugins/maven-pmd-plugin/check-mojo.html).
- Checkstyle's Maven plugin accepts the built-in `sun_checks.xml` and `google_checks.xml`, or any path, URL or classpath resource, as `configLocation`; `violationSeverity`, `maxAllowedViolations` and `includeTestSourceDirectory` are parameters (https://maven.apache.org/plugins/maven-checkstyle-plugin/check-mojo.html).

**(synthesis)** Error Prone plus NullAway covers what SpotBugs and PMD mostly catch, runs inside the compile the project does anyway, and gives each finding a stable name (`[CheckName]`). Each extra tool adds a baseline to keep. So the kit starts with Error Prone and Checkstyle, and leaves SpotBugs and PMD out (ADR draft 0013 puts this to the maintainer).

## 4. Null safety: JSpecify and NullAway

**Facts**
- `@NullMarked` applies to a module, package, class, interface or method; unannotated types inside are treated as non-null. "Packages are not hierarchical, so marking `com.foo` does not mark `com.foo.bar`." `@NullUnmarked` undoes it for a package, class or method (https://jspecify.dev/docs/user-guide/). Maven coordinates: `org.jspecify:jspecify:1.0.1` (from Maven Central). Verified: Spring Boot 4.2.0 brings it transitively via `spring-core:7.1.0`, whereas Spring Boot 3.5.16 does not, so plain `mvn compile` fails on `@NullMarked` `package-info.java` files unless `org.jspecify:jspecify` is on the project's compile classpath.
- NullAway "requires exactly one of the `AnnotatedPackages` or `OnlyNullMarked` configuration arguments to run"; by default it emits warnings, and raising `NullAway` to ERROR makes them errors (https://github.com/uber/NullAway). Options are passed as `-XepOpt:NullAway:AnnotatedPackages=com.uber` or `-XepOpt:NullAway:OnlyNullMarked=true` (verified: leaves unmarked legacy packages alone and checks `@NullMarked` packages).
- JSpecify annotations work in the default mode with no extra flag. `-XepOpt:NullAway:JSpecifyMode=true` checks full JSpecify semantics including generics, is "still under development and may produce false positives", and needs JDK 22+, or JDK 21 (21.0.8+) or 17 (17.0.19+) with `-XDaddTypeAnnotationsToSymbol=true` (note: Error Prone 2.53.0 itself already requires `-XDaddTypeAnnotationsToSymbol=true` on JDK 21); Oracle JDK 17 and 21 are not supported. It needs Error Prone 2.36.0 or newer (https://github.com/uber/NullAway/wiki/JSpecify-Support, https://github.com/uber/NullAway).
- Generics are only partly checked: "Checking of generic class implementations is not yet available" (JSpecify-Support page).
- A `RequireExplicitNullMarking` check exists: a top-level class is covered if "its package is explicitly `@NullMarked` or `@NullUnmarked`" (JSpecify-Support page). Verified: enabled with `-Xep:RequireExplicitNullMarking:WARN` (or `:ERROR`); it catches a new unmarked subpackage under a layer (e.g. `com.myapp.core.unmarkedsub`), and it also reports every unmarked legacy top-level class and unmarked test class (including `NumenorArchitectureTest.java`).

**(synthesis)** `OnlyNullMarked` is the ratchet for nullness with no extra file. New code lives in the three layers and each layer package is `@NullMarked`; legacy code is unmarked, so NullAway leaves it alone. Moving a legacy class into a layer brings it under the checker. Staying out of JSpecify mode keeps the JDK floor at 21 and avoids false positives; the cost is weaker checking of generics.

## 5. Tests: JUnit

**Facts**
- JUnit 6 is "the current generation": latest release 6.1.3, needs Java 17 and Kotlin 2.1 (https://junit.org/, https://docs.junit.org/current/overview.html). JUnit 5's last release is 5.14.5 (https://repo.maven.apache.org/maven2/org/junit/jupiter/junit-jupiter/). The Vintage engine is deprecated.
- **The request said JUnit 5; JUnit 6 has been out since 6.0.0.** Both keep the `org.junit.jupiter.api` package. Verified: a single test class using `@Tag` and `@Test` from `org.junit.jupiter.api` runs unchanged on JUnit 5.12.2 (Spring Boot 3.5.16) and JUnit 6.1.3 (Spring Boot 4.2.0). (Full JUnit 6 migration notes were not audited beyond this.)
- ArchUnit 1.5.0 added JUnit 6 support through a new `archunit-junit6` artifact (https://github.com/TNG/ArchUnit/releases).

## 6. Architecture rules: ArchUnit

**Facts**
- `layeredArchitecture().consideringAllDependencies().layer("Controller").definedBy("..controller..")....whereLayer("Controller").mayNotBeAccessedByAnyLayer().whereLayer("Service").mayOnlyBeAccessedByLayers("Controller")` is the documented form (https://www.archunit.org/userguide/html/000_Index.html).
- `onionArchitecture()` takes `domainModels`, `domainServices`, `applicationServices` and named `adapter(...)` packages: the domain does not depend on the application or on adapters, and "no adapter may depend on another adapter" (same page). Its vocabulary has an application layer between the domain and the adapters.
- Single rules: `noClasses().that().resideInAPackage("..source..").should().dependOnClassesThat().resideInAPackage("..foo..")` (same page). `ImportOption.Predefined.DO_NOT_INCLUDE_TESTS` leaves test classes out (same page).
- `FreezingArchRule.freeze(rule)` stores today's violations in plain-text files and reports only new ones, ignoring line numbers by default. "Once violations are fixed" it "will automatically reduce the known stored violations to prevent any regression". `freeze.store.default.allowStoreCreation` defaults to `false`, `allowStoreUpdate` to `true`, and `freeze.refreeze=true` overwrites the store; the store path must be set with `freeze.store.default.path` (same page). `archunit_ignore_patterns.txt` ignores violations by regular expression over their messages (same page).
- ArchUnit reads class files: 1.5.0 supports class file version 71 (Java 27) (https://github.com/TNG/ArchUnit/releases). It needs compiled classes, so the rules run after `compile`, as JUnit tests.

**(synthesis)**
- `onionArchitecture()` does not fit ADR 0005: the kit has no application layer ("Use cases live in the core"). Use `layeredArchitecture()` with three layers plus the extra rules in the layout proposal in `.scratch/java-preset/design.md`.
- `freeze` ratchets silently: a fixed violation is dropped from the store with no failure, which is the opposite of the stale-entry rule in ADR 0003. So the architecture baseline follows the Python and TypeScript pattern instead: the layers are new packages, and legacy code sits outside them and is listed.
- The rules are Java source that must be compiled with the project's tests. Verified: generating `NumenorArchitectureTest.java` into `.numenor/arch-test/` and binding `build-helper-maven-plugin:3.6.1` (`add-test-source` in phase `generate-test-sources`) from the `numenor` profile compiles and runs it. On a freshly adopted project (only `package-info.java` in each layer), ArchUnit rules require `.allowEmptyShould(true)` or three of the rules fail with `failed to check any classes`. Note also that `layeredArchitecture().consideringOnlyDependenciesInLayers()` does **not** catch a core class calling a legacy class outside the layers — a separate `noClasses().that().resideInAPackage(BASE + ".core..").should().dependOnClassesThat(resideInAPackage(BASE + "..").and(resideOutsideOfPackage(BASE + ".core..")))` rule is needed.
- Verified: depending only on ArchUnit's core `com.tngtech.archunit:archunit:1.5.1` artifact and `org.junit.jupiter.api` (`@Test`, `@Tag`) runs on both JUnit 5.12.2 and JUnit 6.1.3, and coexists with an older project `archunit-junit5:1.3.0` (Maven resolves `archunit:1.5.1` and both test suites pass).
- Verified: `@Tag("numenor-architecture")` with Surefire `-Dgroups=numenor-architecture` and `-DexcludedGroups=numenor-architecture` splits the layer rules from the project's tests (and `-DexcludedGroups` exits 0 with 0 tests when a project has no tests yet).

## 7. Suppressions

The Java suppression forms, each of which the check would have to see:

- `@SuppressWarnings("Name")`: honoured by `javac`, by Error Prone and NullAway (by check name), and by PMD (`@SuppressWarnings("PMD.RuleName")`, or `"PMD"` for all) (https://pmd.github.io/pmd/pmd_userdocs_suppressing_warnings.html, https://errorprone.info/).
- `// NOPMD` on the violating line (PMD page above).
- `@SuppressFBWarnings` for SpotBugs. **(not verified)** The pages I read did not cover it.
- Checkstyle: `SuppressionFilter` reads an XML file of `suppress` elements matching `files`, `checks`, `message`, `id`, `lines`, `columns`; the page does not describe the comment and annotation filters (https://checkstyle.org/filters/suppressionfilter.html). Verified: without `SuppressionCommentFilter` in `.numenor/checkstyle.xml`, `// CHECKSTYLE:OFF` is ignored by Checkstyle (violations inside the block are still reported).
- `@NullUnmarked` (JSpecify page above; verified: disables NullAway checking for the annotated method/class inside a `@NullMarked` package), and `// spotless:off` (verified: ignored by Spotless unless `<toggleOffOn/>` is explicitly configured).

## 8. How each tool supports a baseline

| Tool | Native baseline? | What it does instead | Source |
|---|---|---|---|
| Spotless | No. `ratchetFrom <git ref>` limits the check to files changed since a ref. | A file changed on a branch must be formatted; untouched legacy is ignored. It cannot say a file is now clean, so it has no stale entry, and it checks nothing on the base branch itself. | https://github.com/diffplug/spotless/tree/main/plugin-maven |
| Checkstyle | No. A `SuppressionFilter` XML of per-file, per-check suppressions. | A static list; no count and no stale-entry check. | https://checkstyle.org/filters/suppressionfilter.html |
| PMD | No. `excludeFromFailureFile` lists classes and rules to ignore; `maxAllowedViolations` is a project-wide count. | A list; no count per file and no stale-entry check. | https://maven.apache.org/plugins/maven-pmd-plugin/check-mojo.html |
| SpotBugs | Yes, by CLI: `-excludeBugs <baseline bugs>` ("Exclude bugs that are also reported in the baseline xml output"). The Gradle plugin has `baselineFile = file("baseline.xml")`. The Maven plugin pages I read list no baseline. | A baseline XML of earlier results. No stale-entry check is documented. | https://spotbugs.readthedocs.io/en/latest/running.html, https://github.com/spotbugs/spotbugs-gradle-plugin |
| Error Prone | No. `-XepExcludedPaths` excludes files by regular expression. | Excludes a whole file from every check. | https://errorprone.info/docs/flags |
| NullAway | By construction: only `@NullMarked` packages are checked (`OnlyNullMarked`). | The set of marked packages is the baseline. | https://github.com/uber/NullAway |
| ArchUnit | Yes: `FreezingArchRule`. | A text-file store of violations; fixed ones are removed without failing. | https://www.archunit.org/userguide/html/000_Index.html |

**(synthesis)** Only SpotBugs and ArchUnit have one, and neither reports a stale entry. For the rest, the choice is the one ADR 0010 made for `tsc`: Númenor reads each tool's report and keeps its own baseline of counts per file and rule, failing on a count above the baseline and on one below it. Verified in ticket 02:
- **Checkstyle** writes `target/checkstyle-result.xml` with per-file `<error ... severity="error" source="...Check"/>` entries (needs `BeforeExecutionExclusionFileFilter` on `[/\\]target[/\\]generated-sources[/\\]` so generated sources added in `generate-sources` are excluded).
- **Error Prone + NullAway** emit `[WARNING] <path>:[line,col] [CheckName] ...` (or `[line]` without column) through `javac`; complete and repeatable counts require `-XepAllErrorsAsWarnings` (otherwise default-ERROR checks stop `compile` before `test-compile` and print duplicate error blocks), `-Xmaxwarns 10000` (otherwise `javac` caps warnings at 100), and a clean/forced compile (`clean test-compile`, because an incremental compile with unchanged files emits zero warnings).
- **Spotless** does **not** write a report and truncates its failing-file list past `MAX_FILES_TO_LIST = 10` overflow files (`Violations also present in N other files.`), so stdout parsing cannot build a full-repo format baseline; `spotless:apply` on a copy plus `git diff --name-only` can. `ratchetFrom` also works, but only where the checkout has the base branch (§2).
Nullness and architecture need no baseline file: marked packages and the layer packages are it.

## 9. Gaps this research did not close

1. ~~Every tool's real output on a real project~~ — verified for the Maven preset in ticket 02 (2026-12-15); fixtures saved under `test/fixtures/java/`.
2. ~~`RequireExplicitNullMarking`~~ — verified in ticket 02 (`-Xep:RequireExplicitNullMarking:WARN`; catches new unmarked packages and also flags all unmarked legacy and test classes).
3. ~~`-Pnumenor` profile with Spring Boot parent poms and safe `pom.xml` text editing~~ — verified in ticket 02 (with caveats on `org.jspecify:jspecify` in Boot 3.5, classpath-only Lombok without `<annotationProcessorPaths>`, and skipping XML comments when locating `<profiles>`).
4. Gradle: whether an init script can apply Error Prone's plugin (out of scope for v1).
5. ~~Surefire `groups`/`excludedGroups`, and adding a test source root from a profile~~ — verified in ticket 02 (`build-helper-maven-plugin:3.6.1`, `-Dgroups`/`-DexcludedGroups`).
6. Which Java releases are LTS today: the Oracle roadmap page returned 403. JDK 21 and the JDK 17-to-27 range in the Gradle table are the only JDK facts used.
7. Checkstyle's `google_checks.xml` default severities: out of scope (the kit ships its own `checkstyle.xml`, where every rule defaults to `error`).

## 10. Sonar rules S1075, S2925 and S5778: what the preset's tools can enforce

Checked 2026-12-27 by running Error Prone 2.53.0 (pinned) and 2.54.0, and Checkstyle 14.5.0 (pinned), on small samples, and by reading the rules' source and descriptions (https://github.com/SonarSource/sonar-java).

**Facts**
- S1075 ("URIs should not be hardcoded", production code) looks at literals given to `new URI(...)` and `new File(...)`, and at variables whose name contains `path` or `filename`. A `static final` relative path of one or two segments is allowed, and so is a path used in an annotation.
- S2925 (`"Thread.sleep" should not be used in tests`) flags every such call in a test.
- S5778 ("Only one method invocation is expected when testing runtime exceptions", tests) counts the calls inside the lambda, except a short list that cannot throw, such as `List.of()` and `Optional.empty()`. It applies only when the expected exception is unchecked.
- The kit's Maven profile sets `includeTestSourceDirectory` to `false`, so Checkstyle does not read tests today. Error Prone does.

| Rule | Error Prone | Checkstyle |
| --- | --- | --- |
| S1075 | No check | No dedicated check. A `MatchXpath` query on variable names and literals caught the sample; it is an approximation |
| S2925 | No check | No dedicated check. A `MatchXpath` query on `Thread.sleep` caught the sample, but tests must be scanned |
| S5778 | `AssertThrowsMinimizer` and `AssertThrowsMultipleStatements`, on by default. In both versions they match only JUnit 4's `org.junit.Assert.assertThrows`: the samples were caught with it and missed with JUnit Jupiter's, even with the checks enabled by flag. Support for Jupiter is on Error Prone's `master` branch, not in a release yet | No dedicated check. A `MatchXpath` query counting calls in the lambda caught the samples, but it also flags the calls Sonar allows and checked exceptions, and tests must be scanned |

**(synthesis)** No tool in the preset enforces the three rules today for JUnit 5 or 6, so the Java page covers them, as principles rather than one example per rule. [sonar-java-rules.md](sonar-java-rules.md) sorts all 765 of Sonar's Java rules the same way: a tool, the page, or Sonar only.
