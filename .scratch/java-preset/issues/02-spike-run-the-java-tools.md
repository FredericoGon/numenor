# 02: Spike: run the Java tools on a real project

**What to build:** Settle every **(not verified)** item in `docs/research/java-standards.md` that concerns the Maven preset by running the tools (the marks are spread over §1 to §8; §9 summarises the gaps). Gradle, the list of LTS releases, Checkstyle's `google_checks.xml` and SpotBugs are out of scope. Run them on throwaway single-module Maven projects built to cover common project shapes: a Spring Boot 3.5 parent, JDK 21 and JUnit 5 (one copy also on Boot 4 and JUnit 6), Lombok and MapStruct through `annotationProcessorPaths` with `lombok-mapstruct-binding`, OpenAPI-style generated sources under `target/generated-sources`, one project with a tab-indented pom and comments in odd places, one in a subfolder of its repository, one with an existing, older `archunit-junit5` dependency, and a few deliberate violations. The output is the findings, in this ticket's Comments, plus fixtures for later tickets. No change to `src/` or `kit/`.

Running Maven in an agent sandbox: run `export MAVEN_ARGS="-Dmaven.repo.local=$HOME/.m2/repository"` first, so the downloads are kept for the next role, and put every command under a time limit (for example `timeout 300 mvn ...`), because a command that prints nothing for 10 minutes ends the run. Use `mvn` from the path (ADR 0012).

Check, and record the exact command and output for each:

1. A `numenor` profile in `pom.xml` carrying Spotless, Error Prone with NullAway, Checkstyle and ArchUnit: does `mvn -Pnumenor spotless:check`, `test-compile`, `checkstyle:check` and `test` work, and leave plain `mvn package` unchanged? Include a plain `mvn package` straight after a `-Pnumenor` run, without `clean`: does it run the kit's compiled test left in `target/`? Run one step through a project's own `mvnw` too.
2. Spotless: is the list of failing files in its output stable enough to parse? If not, is there a report file?
3. Error Prone and NullAway: are `[CheckName]` diagnostics in a form that can be counted per file and rule? Are the counts complete and repeatable: do findings that are errors by default stop the compile (and does `-XepAllErrorsAsWarnings` or similar avoid it), does `javac`'s default limit of 100 warnings cut the list, and does an incremental build skip the findings of unchanged files? Does `OnlyNullMarked` leave an unmarked legacy package alone and check a `@NullMarked` one? Does `RequireExplicitNullMarking` catch a new unmarked package, how is it enabled, and does it also report every legacy package? (ADR 0013 enables nothing beyond the default checks, so using it would need a decision.)
4. Checkstyle: where is the XML report written (`checkstyle-result.xml`)? Which severity does the kit's config give each rule?
5. ArchUnit: one generated test class using only `archunit` core and `org.junit.jupiter.api` runs on JUnit 5 and 6. Do the four rules of ADR 0015 pass on a clean layout and on a freshly adopted one (only `package-info.java` in each layer, `adapters` included)? Does each fail on its own violation: a core class using `java.io.File`, a core class using an adapter, one adapter using another, a cycle between core packages? Is a core class that uses a legacy class caught, and if not, which rule catches it? What does the core denylist do with `java.io.Serializable`, `java.io.IOException` and `java.net.URI`?
6. Surefire: do `-Dgroups=numenor-architecture` and `-DexcludedGroups=numenor-architecture` split the layer rules from the project's tests? Is a second test source root from a profile (`build-helper-maven-plugin` or other) needed?
7. A `@SuppressWarnings`, `@NullUnmarked`, `// CHECKSTYLE:OFF` and `// spotless:off` added to a file: what do the tools do with each?
8. How `pom.xml` can be edited safely as text: with and without an existing `<profiles>`, with Spring Boot's parent pom, with comments.
9. Wall time of each step on the throwaway project.
10. Error Prone and NullAway together with Lombok and MapStruct: are Lombok-generated and MapStruct-generated classes handled, in either processor order? Do the `-J` flags with a forked compiler work, so no `.mvn/jvm.config` is needed?
11. AOSP formatting: how many files does `spotless:apply` change on a project written in four-space IntelliJ style (expected: most, through import order), and is the result stable?
12. ArchUnit: a generated test using ArchUnit core 1.5.1 next to a project's older `archunit-junit5`: which version resolves, and do both the project's test and the generated one run?
13. Do all the artifacts come from Maven Central alone? Read the `_remote.repositories` files in the local repository.
14. How can `init` tell that JUnit Jupiter is among the dependencies when it comes through `spring-boot-starter-test`?

**Blocked by:** None

**Status:** ready-for-agent

- [ ] Every item above has an answer in a Comments section, with output
- [ ] `docs/research/java-standards.md` loses the **(not verified)** marks the findings resolve, with the text corrected where a finding disproves it
- [ ] Every finding that changes ADRs 0012 to 0015, the spec, the design or tickets 03 to 13 is listed in Comments with the proposed edit (for instance the `ratchetFrom` fallback if Spotless output cannot be parsed). Those files are not edited here: the maintainer decides before ticket 03 starts
- [ ] Captured outputs, and the small projects they came from, saved under `test/fixtures/java/` as the replay input for tickets 04 and 05. Not under `test/fixtures/projects/`: `npm run fixtures` adopts every folder there as a Python project
- [ ] Generic names only, and no local path, user name or hostname in the fixtures or in this ticket: replace the project folder with `<project>` and the home folder with `<home>`

## Comments

- This ticket is not in the maintainer's original order. It is first after the seam because nothing in the research was run, and tickets 03 to 07 each depend on one of its answers.
