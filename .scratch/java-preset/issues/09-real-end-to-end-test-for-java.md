# 09: Real end-to-end test for Java

**What to build:** Extend the opt-in `NUMENOR_E2E=1` test with a Java project (`mvn` from the path, JDK 21; on Spring Boot 3.5, so it declares `org.jspecify:jspecify` itself): `init`, `check`, a new formatting violation, a core class importing `java.io.File`, a grown baseline, an added `@SuppressWarnings`, `approve-loosening`, then `upgrade`. Document the JDK and network needs in `docs/releasing.md`.

**Blocked by:** 06, 07, 08

**Status:** done

- [x] `NUMENOR_E2E=1 npm test` passes on a machine with JDK 21 and Maven
- [x] Without the variable the test is skipped, as now

## Comments

- Extended the Java `NUMENOR_E2E=1` test in `test/e2e.test.ts` (which already covered `init`, `check`, ArchUnit including `java.io.File`, Error Prone + NullAway, Spotless formatting, Checkstyle, `@NullMarked`, and module placement on a Spring Boot 3.5 / JDK 21 project with JSpecify) to also cover a grown lint baseline (`errorprone:ArrayEquals` in `LegacyHelper.java`), an added `@SuppressWarnings("unchecked")` in `core`, `approve-loosening` followed by a passing `check`, and `upgrade` on a new branch with clean git status and `NumenorArchitectureTest.class` cleanup.
- Documented the `uv`, `npm`, `mvn`, JDK 21+ and cold-cache network requirements in `docs/releasing.md`.
- Verified both `npm run check` (E2E skipped: 368 passed, 5 skipped) and `NUMENOR_E2E=1 npm test` (all 22 files / 373 tests passed).
- After review: the `upgrade` step now starts from an older kit on `main` (older version, looser Checkstyle limit, changed `pom.xml` region, a missing page and a dropped file). It checks that `upgrade` restores them, records the new violation in the baseline, and that `check` passes on the upgrade-only branch. Before, it upgraded an up-to-date project, so an `upgrade` that did nothing also passed.
