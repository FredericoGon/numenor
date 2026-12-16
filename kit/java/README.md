# Java preset

Tool presets shipped by Númenor for Maven projects (ADRs 0012, 0013, 0015):

- `checkstyle.xml`: naming, Javadoc on public types and on the core's public methods, size
  limits, and a filter excluding `target/generated-sources`. `{{packagePath}}` is the project's
  base package.
- `error-prone.args`: `javac` flags for Error Prone and NullAway (`OnlyNullMarked`,
  all Error Prone checks as warnings, 10,000 warning cap, JDK 21 type-annotation flag).
- `pom-profile.xml`: template for the inactive `numenor` profile inserted between
  `<!-- numenor:start -->` and `<!-- numenor:end -->` in `pom.xml`. It sets `showWarnings` and
  the `skip` settings itself, so the project's own pom cannot hide findings from the check.
- `standards-link-block.md`: link block inserted at the top of `docs/coding-standards.md`,
  pointing to `.numenor/pages/{principles,java,architecture/hexagonal}.md`.
- `versions.json`: exact plugin and library versions pinned by the kit.
