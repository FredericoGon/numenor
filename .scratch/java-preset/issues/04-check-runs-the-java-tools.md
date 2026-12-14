# 04: `numenor check` runs the Java tools

**What to build:** The check steps for Java (spec "Check steps (Java)"; stories 4, 7, 9; ADRs 0013, 0015): integrity of `.numenor/` and the marked pom region, `spotless:check`, the Error Prone and NullAway compile, `checkstyle:check`, the layer rules as their own step, the project's tests, module placement (a new `.java` file outside the layers fails, a deleted legacy file is stale). Every step runs as `mvn -B -ntp -Pnumenor …` (the project's own `mvnw` when it has one) through the process runner. Reporting is as for the other languages: each failure is attributable to one step.

Baselines are not read yet: this ticket's check passes on a clean project and fails on any violation.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] On a clean adopted project every step passes
- [ ] A class in `core` importing `java.io.File`, `jakarta.persistence`, `org.springframework.transaction` or `org.springframework.web`, or depending on an adapter or a cycle, fails the layer step with the rule named; the same code in `adapters` passes; `@Component` and `org.slf4j` in `core` pass
- [ ] Generated sources and MapStruct `*Impl` classes are not reported by Error Prone, NullAway or Checkstyle
- [ ] A project's own ArchUnit test still runs as part of the project's tests
- [ ] A new unmarked package, a badly formatted file and a Checkstyle violation each fail their own step
- [ ] A new `.java` file outside the layers fails module placement
- [ ] Tested with replayed tool output (ticket 02's fixtures) and, in the opt-in test, with the real tools

