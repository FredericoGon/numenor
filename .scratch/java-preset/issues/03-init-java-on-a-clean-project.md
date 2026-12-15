# 03: `numenor init --java` adopts a clean Maven project

**What to build:** The first Java tracer bullet (spec "`init --java`", "Presets"; stories 1 to 3, 9; ADRs 0012, 0013, 0015). Add the Java `Language` implementation and `kit/java/` (`checkstyle.xml`, Error Prone flags, `pom-profile.xml` template, `versions.json`, `README.md`). `init --java --pattern hexagonal --package <base>`:

- refuses as the spec lists, each with its reason and the tree unchanged (JDK below 21 names Error Prone's requirement; a multi-module pom and a pom it cannot place the region in are refused); accepts any Spring Boot or JUnit version, and Lombok and MapStruct when they are in `<annotationProcessorPaths>`; uses `mvn` from the path or the project's own `mvnw` and creates no wrapper;
- reads JUnit Jupiter and JSpecify from one `mvn -B -ntp dependency:tree -Dincludes=org.junit.jupiter:*,org.jspecify:*` call, since either may be transitive. Without `org.jspecify:jspecify` on the compile classpath (a `test` scope does not count) it refuses with the exact dependency to add, version 1.0.1; it never adds it itself;
- refuses a project with Lombok or MapStruct's processor among its dependencies and no `<annotationProcessorPaths>` in `pom.xml`, saying to configure that first (ADR 0012);
- writes `.numenor/` (generated from the kit version and `numenor.json`, as for the other languages, including the generated `NumenorArchitectureTest.java`), inserts the marked `numenor` profile into `pom.xml` in the pom's own indentation (tabs or spaces) and without touching its comments, skipping XML comments when it looks for `<profiles>`, `</profiles>` and `</project>`, writes `package.json` with the `check` script, `numenor.json`, and creates `core/`, `adapters/`, `entrypoints/` under the base package with a `package-info.java` marked `@NullMarked` in each;
- lists existing source files outside the layers as legacy modules.

Reuse the shared code the other languages' `init` uses, instead of copying it: `uncommittedChangesProblem` (`src/core/uncommitted-changes.ts`) for the uncommitted-changes refusal, which accepts the kit's own uncommitted install, and `adoptionCheckSection` (`src/core/adoption-check.ts`) for the summary of the check, with Java's own usual causes by step name once ticket 04 adds the steps.

The kit's files hold what ticket 02 settled: the Error Prone flags `-XDaddTypeAnnotationsToSymbol=true`, `-XepAllErrorsAsWarnings` and `-Xmaxwarns 10000` (ADR 0013); the `BeforeExecutionExclusionFileFilter` for `target/generated-sources` in `checkstyle.xml`; and the five ArchUnit rules of ADR 0015, each with `.allowEmptyShould(true)`, with `java.net.URI` and `java.io.Serializable` allowed in the core. The projects in `test/fixtures/java/projects/` were written before these decisions: all their poms but `boot3-violations` lack `-XepAllErrorsAsWarnings`, and their `NumenorArchitectureTest.java` lacks the fifth rule and the two allowed classes. Follow the ADRs, not those copies.

Baselines, the check steps, the loosening guard, upgrade and the kit page are later tickets: `check` on a Java project says so until ticket 04.

**Blocked by:** 01, 02

**Status:** done

- [x] On a throwaway Maven repo with one clean class, `init --java` writes the expected files and `git status` shows only those
- [x] Each refusal gives its reason and leaves the tree unchanged
- [x] The kit's own uncommitted install in `package.json` and `package-lock.json` is accepted; any other uncommitted change to a tracked file is refused
- [x] `mvn package` is unchanged by the profile (profile inactive); `mvn -Pnumenor …` accepts the written configs (checked by hand or in the opt-in e2e test)
- [x] A tab-indented pom and a four-space pom both get a profile in their own style, and every existing comment is unchanged
- [x] A pom with a commented-out `<profiles>` block (`test/fixtures/java/projects/tab-comments-pom/pom.xml`) gets its region outside the comment
- [x] A project without JSpecify on the compile classpath is refused with the dependency to add; one that gets it transitively is accepted
- [x] A project with Lombok only in `<dependencies>` is refused with the reason; one with it in `<annotationProcessorPaths>` is accepted
- [x] The generated architecture test has the five rules and passes on the freshly adopted project (checked by hand or in the opt-in e2e test)
- [x] `--base-branch <name>` is recorded in `numenor.json`
- [x] Tested through the CLI entry against temporary git repos, with the process runner faked

## Comments

- **Error Prone flags in `kit/java/error-prone.args` and `pom-profile.xml`:** tested passing `@.numenor/error-prone.args` as a `<compilerArgs>` entry with real `maven-compiler-plugin` + `<fork>true</fork>` on OpenJDK 21; `javac` rejects nested `@argfile` flags (`error: invalid flag: @...`) because `maven-compiler-plugin` already invokes forked `javac` via its own `@argfile`. Keeping `kit/java/error-prone.args` as the single source of truth — copied to `.numenor/error-prone.args` and expanded into `<arg>` entries when rendering `kit/java/pom-profile.xml` — preserves visibility in `.numenor/` with no duplication.
- **Language-agnostic placeholder for `check`:** added an optional `checkUnavailable` message on the `Language` interface (checked in `src/core/check.ts`) so Java reports that `check` is not available yet without adding a language branch in the shared engine. `adoptionCheckSection` will be wired into `init`'s summary in ticket 04 once Java's check steps exist.
- **Real Maven / JDK 21 verification:** ran `src/entrypoints/cli.ts init --java --pattern hexagonal --package com.myapp` against throwaway git repos on OpenJDK 21.0.13 and Maven 3.10.0 (both Spring Boot 3.5.16 / JUnit 5 and Spring Boot 4.2.0 / JUnit 6 with transitive JSpecify): `git status` listed only the expected 11 files; plain `mvn package`, `-Pnumenor spotless:check`, `-Pnumenor clean test-compile` (0 Error Prone/NullAway warnings), `-Pnumenor checkstyle:check`, and `-Pnumenor test -Dgroups=numenor-architecture` (6 tests) all passed; probes confirmed `java.net.URI` and `java.io.Serializable` pass in `core`, while `java.io.IOException` fails `coreDoesNotDependOnOutsideWorld` and a core-to-legacy call fails `coreDoesNotDependOnLegacyCode`.
