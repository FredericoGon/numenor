# 12: Adopt in the second Java project

**What to build:** Run `numenor init --java` on a second Java project of a different shape (named in its own repository, never here), as a 0.4.1 change. Record in Comments, with generic names only, what the first adoption did not show, such as a project in a repository subfolder (ADR 0011) or one with an ArchUnit dependency and test of its own.

**Blocked by:** 11

**Status:** done

- [x] `npm run check` passes on the adoption branch in the project folder
- [x] The project's own architecture tests, if it has any, and the kit's both run
- [x] Findings recorded here, with generic names only

## Comments

Adopted with 0.4.0 on a branch, 2026-12-18, after one project-side fix. Generic names only.

**Shape:** Spring Boot 3.5 under `spring-boot-starter-parent`, JDK 21, `mvn` with no wrapper. The Maven project is in a repository subfolder (ADR 0011). About 165 source files (223 compiled with generated code), Lombok, MapStruct, generated OpenAPI stubs, JPA with Liquibase, and one ArchUnit test class of its own.

**Blocker in 0.4.0:** `init` stopped at `mvn -Pnumenor clean test-compile`. Error Prone 2.53.0's `StringConcatToTextBlock` check threw `NoSuchElementException` (`Iterables.getLast` in `matchLiteral`) on an exception class whose constructor takes a Lombok `@NonNull String message`. The only string literal there is the one Lombok generates, with no source position. `-XepAllErrorsAsWarnings` doesn't help, because it is a crash, not a finding. With only that check turned off, the project compiled. The project then replaced `@NonNull` in its five such constructors with `super(Objects.requireNonNull(message))`, in a commit of its own, and adopted with no Númenor file edited. Any project that has Lombok `@NonNull` on a constructor parameter hits this.

**Baselined:** 231 unformatted files, 234 lint violations, 165 legacy modules, no type entries.

**Results:** `npm run check` passed all 12 steps in about 254 s. `mvn package` passed before and after (about 58 s and 59 s). The project's own ArchUnit test (5 tests) and the kit's (6 tests) both ran and passed in the same build. A new `core` class returning `null` failed the check on NullAway and Checkstyle, as in ticket 11.

**What the first adoption did not show:**
- In a subfolder, `init` wrote the guidance section into the repository root's instructions file, outside the project folder. In this repository that file is git-ignored, so the adoption commit lacked it. `init` printed it as `../<file>`, with no warning.
- The check time grows with the project: 254 s here against 126 s, almost all of it the clean compile and the tests.
- `.numenor/error-prone.args` is a copy of the flags placed in the pom profile, so editing it alone changes nothing (the integrity step fails on it anyway). The pom is the source of truth. The README in `.numenor/` could say so.
