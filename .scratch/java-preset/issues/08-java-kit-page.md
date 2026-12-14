# 08: The Java kit page and the hexagonal line

**What to build:** `kit/pages/java.md` (types and data, errors, design, suppressions, tests: outline in `design.md` §2), written to hold only what no tool checks; one added line in `kit/pages/architecture/hexagonal.md` for the Java packages, `interface` ports and ArchUnit as the tool that enforces the layers (the Java page itself does not mention ArchUnit); the `{ language: "java", pattern: "hexagonal" }` pair in `KIT_PAIRS` so the budget test covers it; the `java` guidance link block; the kit README. Nothing here names a real project.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] The budget test passes for java/hexagonal (about 2,000 of 3,000 tokens), and fails when the page is padded
- [ ] The page repeats nothing from the principles page (comments say why, never what) and has no rule about `//` comments
- [ ] Every rule on the page is something no tool in the preset checks (reviewed against the generated Checkstyle, Error Prone and ArchUnit config)
- [ ] The Python and TypeScript pages are unchanged apart from the shared hexagonal line

