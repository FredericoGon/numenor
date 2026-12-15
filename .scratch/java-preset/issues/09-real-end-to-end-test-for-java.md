# 09: Real end-to-end test for Java

**What to build:** Extend the opt-in `NUMENOR_E2E=1` test with a Java project (`mvn` from the path, JDK 21; on Spring Boot 3.5, so it declares `org.jspecify:jspecify` itself): `init`, `check`, a new formatting violation, a core class importing `java.io.File`, a grown baseline, an added `@SuppressWarnings`, `approve-loosening`, then `upgrade`. Document the JDK and network needs in `docs/releasing.md`.

**Blocked by:** 06, 07, 08

**Status:** ready-for-agent

- [ ] `NUMENOR_E2E=1 npm test` passes on a machine with JDK 21 and Maven
- [ ] Without the variable the test is skipped, as now

