# 08: The Java kit page and the hexagonal line

**What to build:** `kit/pages/java.md` (types and data, errors, design, suppressions, tests: outline in `design.md` §2), written to hold only what no tool checks; one added line in `kit/pages/architecture/hexagonal.md` for the Java packages, `interface` ports and ArchUnit as the tool that enforces the layers (the Java page itself does not mention ArchUnit); the `{ language: "java", pattern: "hexagonal" }` pair in `KIT_PAIRS` so the budget test covers it; the `java` guidance link block; the kit README. Nothing here names a real project.

**Blocked by:** 03

**Status:** done

- [x] The budget test passes for java/hexagonal (about 2,000 of 3,000 tokens), and fails when the page is padded
- [x] The page repeats nothing from the principles page (comments say why, never what) and has no rule about `//` comments
- [x] Every rule on the page is something no tool in the preset checks (reviewed against the generated Checkstyle, Error Prone and ArchUnit config)
- [x] The Python and TypeScript pages are unchanged apart from the shared hexagonal line

## Comments

- **Spring guidance vs ArchUnit:** `design.md` §2 mentioned transactions and security alongside wiring in the Spring bullet, but the generated `NumenorArchitectureTest.java` already bans `org.springframework.transaction..` and `org.springframework.security..` in `core..`. Kept the Java page to what ArchUnit does not check: tolerating stereotype annotations (`@Service`, `@Component`) on core classes while keeping Spring wiring (`@Configuration`, `@Bean`, `@Value`, `@ConfigurationProperties`) in adapters and entrypoints.
- **Adoption docs wired into `init --java`:** following the TypeScript kit-page ticket, wired `readJavaKit()` to load `principles.md`, `java.md`, `architecture/hexagonal.md` and `kit/java/standards-link-block.md`, added `src/core/languages/java/docs.ts`, and updated `initJava` to write `CLAUDE.md`/`AGENTS.md`, `docs/coding-standards.md` and the Java adoption ADR (removing the "Not available yet" placeholder). Updated `kit/java/README.md` to list `standards-link-block.md`; top-level `README.md` stays for ticket 10.
- **Budget check:** `java/hexagonal` is 2,169 of 3,000 tokens (1,320 words), compared with 1,977 for `python/hexagonal` and 2,040 for `typescript/hexagonal`.

