# The Java preset uses Spotless, Error Prone with NullAway, Checkstyle, ArchUnit and the project's JUnit, and the check needs JDK 21

**Status:** accepted (2026-12-14).

**Update (2026-12-15):** after running the tools (ticket 02 of the Java preset): the Error Prone flags are settled, Checkstyle excludes generated sources itself, a layer package without `@NullMarked` fails the check, and Lombok and MapStruct need `annotationProcessorPaths`.

The preset constrains the tools it runs, never the project's own dependencies or build (ADR 0012). The tools, pinned in the kit as of 2026-12-14 (Spotless Maven plugin 3.12.0 with google-java-format 2.0.0, Error Prone 2.53.0, NullAway 0.14.4, Checkstyle 14.5.0, ArchUnit 1.5.1):

- **Format**: Spotless with google-java-format in AOSP style (four-space indent), 100 columns. Four-space indentation is IntelliJ's default style, so on such projects AOSP changes far fewer lines than Google style when a file is formatted, mostly import order and the lines over 100 columns. Imports follow google-java-format's single ASCII-sorted block.
- **Bug patterns**: Error Prone as a `javac` plugin, with its own default checks and nothing extra enabled. Every finding it reports is counted by the ratchet like any lint finding (ADR 0014). Complete, repeatable counts need `-XepAllErrorsAsWarnings` (otherwise a check that is an error by default stops the build before the tests compile), `-Xmaxwarns 10000` (`javac` stops printing at 100 warnings) and a clean build. On JDK 21, Error Prone also requires `-XDaddTypeAnnotationsToSymbol=true`.
- **Null safety**: JSpecify `@NullMarked`, checked by NullAway in `OnlyNullMarked` mode (not JSpecify mode, which is still under development and may give false positives). NullAway's findings are never baselined: any one fails the check (ADR 0014). `OnlyNullMarked` silently skips an unmarked package, so the check itself requires a `package-info.java` marked `@NullMarked` in every package under a layer that holds `.java` files. Error Prone's `RequireExplicitNullMarking` is not used for this: it also reports every legacy and test class.
- **Style and size limits**: Checkstyle with a kit-owned config: naming, Javadoc on the public surface of the layers (public types, and the methods of the core's ports and use cases) and size limits as a backstop, like the TypeScript preset's (complexity 12, 6 parameters, 80 lines). No rule about comments in code: that is a judgement on the principles page ("comments say why, never what"), which the Java page does not repeat.
- **Architecture**: ArchUnit, run as JUnit tests. The rules belong to the hexagonal pattern (ADR 0015), not to the Java page.
- **Tests**: the project's own, through Surefire. The generated architecture test uses only `org.junit.jupiter.api` and ArchUnit's core artifact, so it runs on the project's JUnit 5 or JUnit 6; the kit pins neither. Both are in use (5 under Spring Boot 3.5, 6 under Boot 4).
- **Lombok and MapStruct** are supported, not refused: they are common in Spring Boot services. The kit does not change their processor setup, but it needs them in `annotationProcessorPaths`; `init` refuses a project that has them only on the classpath (ADR 0012). Generated sources live under `target/generated-sources` and are not checked: Error Prone and NullAway exclude that path by flag, and Checkstyle by a `BeforeExecutionExclusionFileFilter` in the kit's config.

**JDK**: the check needs JDK 21 to run Error Prone 2.53 (older JDKs need older Error Prone). `init` refuses a project whose build JDK is older, saying why; this is the tool's limit, not a preference. The project may still compile to an older target with `--release`, and the kit sets no upper limit.

SpotBugs and PMD are left out. Error Prone and NullAway cover most of what they find inside the compile the project already runs; each extra tool adds a baseline to maintain, and neither has a baseline that reports stale entries (research §8). A project may still run them itself.

## Considered options

- **Add SpotBugs and PMD**: not chosen for v1; overlapping findings, a slower check and two more baselines. Easy to add later.
- **Google style (two-space) formatting**: rejected; it rewrites essentially every line of every file in a four-space project.
- **A curated list of Error Prone checks raised to errors**: rejected; a list of ours to maintain. The default checks, enforced through the ratchet, are enough.
- **JDK 17 floor with Error Prone 2.42.0**: rejected; no target project needs it, and the kit would pin a tool a release train behind.
- **Adopt on an older JDK without the Error Prone step**: rejected for v1; it leaves a gap in the guarantees, and the baselines would shift when the JDK later changes. Revisit if a JDK 17 project appears.
- **NullAway in JSpecify mode**: rejected for now; needs JDK 22+ or a flag, and may give false positives.
- **A Checkstyle rule against `//` comments**: rejected; whether a comment is worth having is judgement, which the principles page already covers.
- **Pin JUnit 6**: rejected; it would force every JUnit 5 project to change its tests to adopt the kit.

## Decision

As above.
