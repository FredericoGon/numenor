# 02: Spike: run the Java tools on a real project

**What to build:** Settle every **(not verified)** item in `docs/research/java-standards.md` §9 by running the tools, on throwaway single-module Maven projects built to cover common project shapes: a Spring Boot 3.5 parent, JDK 21 and JUnit 5 (one copy also on Boot 4 and JUnit 6), Lombok and MapStruct through `annotationProcessorPaths` with `lombok-mapstruct-binding`, OpenAPI-style generated sources under `target/generated-sources`, one project with a tab-indented pom and comments in odd places, one in a subfolder of its repository, one with an existing, older `archunit-junit5` dependency, and a few deliberate violations. The output is a short findings file appended to this ticket plus fixtures for later tickets. No change to `src/` or `kit/`.

Check, and record the exact command and output for each:

1. A `numenor` profile in `pom.xml` carrying Spotless, Error Prone with NullAway, Checkstyle and ArchUnit: does `./mvnw -Pnumenor spotless:check`, `test-compile`, `checkstyle:check` and `test` work, and leave plain `./mvnw package` unchanged?
2. Spotless: is the list of failing files in its output stable enough to parse? If not, is there a report file?
3. Error Prone and NullAway: are `[CheckName]` diagnostics in a form that can be counted per file and rule? Does `OnlyNullMarked` leave an unmarked legacy package alone and check a `@NullMarked` one? Does `RequireExplicitNullMarking` catch a new unmarked package, and how is it enabled?
4. Checkstyle: where is the XML report written (`checkstyle-result.xml`)? Which severity does the kit's config give each rule?
5. ArchUnit: one generated test class using only `archunit` core and `org.junit.jupiter.api` runs on JUnit 5 and 6. Do the five rule groups of ADR 0015 pass on a clean layout and fail on a core class that imports `java.io.File`, calls `Instant.now()`, or depends on an adapter? Is the field-injection rule's constant name right?
6. Surefire: do `-Dgroups=numenor-architecture` and `-DexcludedGroups=numenor-architecture` split the layer rules from the project's tests? Is a second test source root from a profile (`build-helper-maven-plugin` or other) needed?
7. A `@SuppressWarnings`, `@NullUnmarked` and `// CHECKSTYLE:OFF` added to a file: what do the tools do with each?
8. How `pom.xml` can be edited safely as text: with and without an existing `<profiles>`, with Spring Boot's parent pom, with comments.
9. Wall time of each step on the throwaway project.
10. Error Prone and NullAway together with Lombok and MapStruct: are Lombok-generated and MapStruct-generated classes handled, in either processor order? Do the `-J` flags with a forked compiler work, so no `.mvn/jvm.config` is needed?
11. AOSP formatting: how many files does `spotless:apply` change on a project written in four-space IntelliJ style (expected: most, through import order), and is the result stable?
12. ArchUnit: a generated test using ArchUnit core 1.5.1 next to a project's older `archunit-junit5`: which version resolves, and do both the project's test and the generated one run?
13. Do all the tools resolve through a private Maven Central mirror? (Record what was and was not possible.)

**Blocked by:** None

**Status:** ready-for-agent

- [ ] Every item above has an answer in a Comments section, with output
- [ ] ADRs 0012 to 0015 get an update line wherever a finding changes them, and `docs/research/java-standards.md` loses the **(not verified)** marks it resolves
- [ ] Captured outputs saved under `test/fixtures/` as the replay input for tickets 04 and 05 (generic names only)
- [ ] If any finding breaks the plan (for instance Spotless output cannot be parsed and the `ratchetFrom` fallback is needed), tickets 03 to 07 are edited before they start

## Comments

- This ticket is not in the maintainer's original order. It is first after the seam because nothing in the research was run, and tickets 03 to 07 each depend on one of its answers.
