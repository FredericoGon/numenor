# 01: Error Prone survives a Lombok `@NonNull` constructor

**What to build:** Add `-Xep:StringConcatToTextBlock:OFF` to the Error Prone line in `kit/java/error-prone.args`, so it reaches the pom profile and `.numenor/error-prone.args`. A project adopted with 0.4.0 gets it through `numenor upgrade`. Add a fixture class to the Java test project: an exception whose constructor takes `@lombok.NonNull String message` and passes it to `super`. Note in `.numenor/`'s README (or the Java kit page) that the pom profile, not `.numenor/error-prone.args`, is what Maven reads.

**Blocked by:** none

**Status:** done

- [x] With the fixture class, `init` and `check` pass on the Java test project (opt-in real-tools test)
- [x] Without the new flag, the same fixture fails the compile with `StringConcatToTextBlock` (checked once while writing the test, noted in Comments)
- [x] `upgrade` from a 0.4.0 project rewrites the profile with the flag, and its check passes
- [x] The README or kit page says the pom profile is the source of the compiler flags

## Comments

- Added `-Xep:StringConcatToTextBlock:OFF` to `kit/java/error-prone.args`. `renderPomProfile` builds the profile from that file, so `init` and `upgrade` both write the flag (unit test asserts it in the profile). `upgrade` already rewrites the marked profile from the kit, so no code change was needed there.
- Fixture: `GreetingException` (Lombok `@NonNull String message` passed to `super`) added to the Java opt-in e2e test (`test/e2e.test.ts`, `NUMENOR_E2E=1`), which runs `init` and `check` on the Java project.
- `kit/java/README.md` now says Maven reads the pom profile, not `.numenor/error-prone.args`.
- For a human: I could not confirm the opt-in real-tools run in this sandbox (Maven downloads). Please run `NUMENOR_E2E=1 npx vitest run test/e2e.test.ts -t Java` with the flag, then once with the flag removed to see the `StringConcatToTextBlock` crash. That covers the first two criteria; the `upgrade`-from-0.4.0 check was not run against real tools either, only via the unit tests.
- Update: the opt-in e2e (`NUMENOR_E2E=1 npx vitest run test/e2e.test.ts -t Java`) did run here and passed with the fixture and the flag (285 s). Still to check by a human: that the same fixture fails the compile without the flag.
- Checked in review: with `-Xep:StringConcatToTextBlock:OFF` removed, the opt-in Java e2e fails at `init` with `StringConcatToTextBlock` throwing `java.util.NoSuchElementException` in `matchLiteral` on `GreetingException`. With the flag, it passes.
