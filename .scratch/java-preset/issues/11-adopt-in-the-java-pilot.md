# 11: Adopt 0.4.0 in the Java pilot

**What to build:** Run `numenor init --java` on the first pilot (named in its own repository, never here), on a branch, as ADR 0008 did for the Python pilot. Record in this ticket's Comments the counts baselined, the refusals met, what the kit got wrong, and the fixes for 0.4.1. If `init` refuses because JSpecify or `<annotationProcessorPaths>` is missing (ADR 0012), the project adds it in a commit of its own before adopting. The pilot is also the test of the JDK 21 floor, the single-module limit, the AOSP format baseline and the Lombok and MapStruct setup.

**Blocked by:** 10

**Status:** done

- [x] The pilot's `npm run check` passes on the adoption branch
- [x] Findings recorded here, with generic names only

## Comments

Adopted with 0.4.0 on a branch, 2026-12-18. Generic names only.

**Shape:** Spring Boot 3.5 under `spring-boot-starter-parent`, JDK 21, `mvn` with no wrapper, pom at the repository root. About 120 source files (about 180 classes with generated OpenAPI stubs), Lombok and MapStruct as annotation processors, about 530 unit tests, no ArchUnit tests of its own.

**Refusals:** none. JSpecify and `<annotationProcessorPaths>` were already in place, so the JDK 21 floor, the single-module limit and the Lombok and MapStruct setup all held.

**Baselined:** 203 unformatted files, 120 lint violations (mostly `MissingJavadocType` and `ParameterNumber`), 121 legacy modules (every existing class), no type entries.

**Results:** `npm run check` passed all 12 steps in about 126 s. `mvn package` passed before and after (about 36 s and 30 s). The kit's architecture test ran in the normal build (6 tests). A new `core` class returning `null` failed the check on NullAway and on Checkstyle's Javadoc rules.

**What the kit got wrong:**
- When a Maven step fails, `init` and `check` show stderr instead of stdout whenever stderr is not empty (`(run.stderr || run.stdout)`). With `JAVA_TOOL_OPTIONS` set, stderr holds only its `Picked up ...` line, so Maven's `[ERROR]` lines (here, a plugin download refused) were hidden.
- A failed `init` leaves the pom region, `.numenor/` and the layer packages written, with no undo.
- The summary lists a skipped loosening guard as `passed`. `check.ts` records it as `ok: true`.
- `init` doesn't warn when a file it writes is git-ignored. Here the repository's local exclude hid `package.json`, so the commit needed `git add -f`.
- Its summary doesn't say which existing hand-written files it edited (the guidance section).
- The check is slow and noisy: the full Maven test log, and about 2 minutes, mostly the clean compile and the tests.
