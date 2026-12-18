# 01: Error Prone survives a Lombok `@NonNull` constructor

**What to build:** Add `-Xep:StringConcatToTextBlock:OFF` to the Error Prone line in `kit/java/error-prone.args`, so it reaches the pom profile and `.numenor/error-prone.args`. A project adopted with 0.4.0 gets it through `numenor upgrade`. Add a fixture class to the Java test project: an exception whose constructor takes `@lombok.NonNull String message` and passes it to `super`. Note in `.numenor/`'s README (or the Java kit page) that the pom profile, not `.numenor/error-prone.args`, is what Maven reads.

**Blocked by:** none

**Status:** ready-for-agent

- [ ] With the fixture class, `init` and `check` pass on the Java test project (opt-in real-tools test)
- [ ] Without the new flag, the same fixture fails the compile with `StringConcatToTextBlock` (checked once while writing the test, noted in Comments)
- [ ] `upgrade` from a 0.4.0 project rewrites the profile with the flag, and its check passes
- [ ] The README or kit page says the pom profile is the source of the compiler flags
