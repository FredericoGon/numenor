# 03: `numenor init --java` adopts a clean Maven project

**What to build:** The first Java tracer bullet (spec "`init --java`", "Presets"; stories 1 to 3, 9; ADRs 0012, 0013, 0015). Add the Java `Language` implementation and `kit/java/` (`checkstyle.xml`, Error Prone flags, `pom-profile.xml` template, `versions.json`, `README.md`). `init --java --pattern hexagonal --package <base>`:

- refuses as the spec lists, each with its reason and the tree unchanged (JDK below 21 names Error Prone's requirement; a multi-module pom and a pom it cannot place the region in are refused); accepts Lombok, MapStruct and any Spring Boot or JUnit version; uses `mvn` from the path or the project's own `mvnw` and creates no wrapper;
- writes `.numenor/` (generated from the kit version and `numenor.json`, as for the other languages, including the generated `NumenorArchitectureTest.java`), inserts the marked `numenor` profile into `pom.xml` in the pom's own indentation (tabs or spaces) and without touching its comments, writes `package.json` with the `check` script, `numenor.json`, and creates `core/`, `adapters/`, `entrypoints/` under the base package with a `package-info.java` marked `@NullMarked` in each;
- lists existing source files outside the layers as legacy modules.

Baselines, the check steps, the loosening guard, upgrade and the kit page are later tickets: `check` on a Java project says so until ticket 04.

**Blocked by:** 01, 02

**Status:** ready-for-agent

- [ ] On a throwaway Maven repo with one clean class, `init --java` writes the expected files and `git status` shows only those
- [ ] Each refusal gives its reason and leaves the tree unchanged
- [ ] `./mvnw package` is unchanged by the profile (profile inactive); `./mvnw -Pnumenor …` accepts the written configs (checked by hand or in the opt-in e2e test)
- [ ] A tab-indented pom and a four-space pom both get a profile in their own style, and every existing comment is unchanged
- [ ] `--base-branch <name>` is recorded in `numenor.json`
- [ ] Tested through the CLI entry against temporary git repos, with the process runner faked
