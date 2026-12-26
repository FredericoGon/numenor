# Java preset: design (before the spec)

**Status:** decided in ADRs 0012 to 0015 (2026-12-14), revised for the project shapes the preset must support (see "Project shapes to support") and for what ticket 02 found when it ran the tools (2026-12-15). Research: `docs/research/java-standards.md`. Nothing in `src/` or `kit/` has changed.

## 1. The per-language seam: I agree it comes first

Read in `src/core/`: the language is chosen by a two-way test in about twelve places, and **the `else` branch is Python**, so a third language added as one more `?:` would silently run Python's code.

| File | The branch |
|---|---|
| `check.ts` | `readProjectSettings` (parses only `typescript`, else Python), `readSettings`, `differingFiles` (kit files), `staleEntries`, the step list, module placement and its message text (`files` vs `modules`, `src` vs `package`), `hasTestScript` (an npm idea) |
| `upgrade.ts` | a whole separate `upgradeTypescript`; the Python path is the rest of `upgrade()` |
| `loosening.ts` | one large `if (settings.language === "typescript")` in `computeBranchLoosenings`, then Python's snapshot diff |
| `debt-report.ts` | the baseline reads (twice) and how a legacy module becomes a file |
| `baseline.ts` | `shrinkTypescriptBaselines` vs `shrinkBaselines` |
| `settings.ts` | two interfaces, a union, and a serializer that branches |
| `init.ts` | flag parsing for `--python`, delegating `--typescript` to `init-typescript.ts` |
| `ports.ts` | `pythonKit()` and `typescriptKit()` as separate fields on `Ports` |

The language-specific files are already named `typescript-*.ts` and sit beside the shared ones in `core/`, and `Settings | TypescriptSettings` is repeated in signatures. A fourth branch would also have to touch every one of these.

**Proposal:** a `Language` interface, one implementation per language, chosen from a registry by `settings.language`; the shared engine (`runCheckSteps`, the ratchet, the loosening guard's approval and fingerprint, the debt report) calls it.

```
interface Language {
  id: "python" | "typescript" | "java"
  parseSettings(json): Settings | string        // numenor.json
  kitFiles(kitVersion, settings): Record<path, text>   // .numenor/ contents
  steps(ports, root): Step[]                     // the tool steps
  measureBaselines(ports, root, runs): StaleReport      // lint, format, types
  shrinkBaselines(ports, root, kitVersion, settings)
  recordBaselines(...)                           // init and upgrade
  debtEntries(ports, root, settings): DebtEntry[]
  looseningFindings(readBase, readCurrent, changed, upgradeOnly): string[]
  placement(ports, root, settings): { unlisted, stale }
  layersDescription(settings): string            // "src/{core,...}", "com.myapp.{core,...}"
  init(args, cwd, ports): CliResult
  upgrade(root, kitVersion, settings, ports): CliResult
}
```

`Settings` becomes a discriminated union with a `languageOf` lookup and no `else` default (an unknown language is an error). Steps: (1) move the Python and TypeScript code behind the interface with no behaviour change, the existing test suite as the net; (2) only then add Java. `Ports` would carry `kit(language)` instead of one accessor per language. The `src/core/` folder would gain `languages/python/`, `languages/typescript/`, `languages/java/`, which the layers rule in `.dependency-cruiser.cjs` must allow.

One difference to settle in the refactor: Python and TypeScript both assume npm (`package.json` with a `check` script, `hasTestScript`); a Java project needs the same minimal `package.json` for `npm run check`, but its tests do not run through `npm test`.

## Project shapes to support

The preset targets common single-module Maven services: at a repository root or in a subfolder, with or without Lombok, MapStruct and JPA, with no layering or with a layout and architecture tests of their own, under a parent pom the project may not control, and built by a CI whose Maven command the project may not control. Consequences: Maven only, `mvn` from the path, no wrapper created; the check runs locally and in agent sessions, not in the project's CI; Lombok and MapStruct supported; AOSP formatting; fixed layer names with every existing file legacy; and a principle that the preset constrains the tools it runs, never the project's own dependencies or build.

## 2. Hexagonal layout for Java

`numenor.json` for Java: `"language": "java"`, `"package": "com.myapp"`, `"buildTool": "maven"`, `"legacyModules"` as source file paths relative to the project folder (as TypeScript does; the ArchUnit rules scope themselves to the layer packages and do not need the list).

```
myapp/                                  project folder
  pom.xml  .mvn/ (if the project has one)   project's own; pom.xml gains the marked numenor profile (ADR 0012)
  package.json  numenor.json  .numenor/ kit-owned: configs, pages, generated ArchitectureTest, versions
  src/main/java/com/myapp/
    core/            domain, use cases, ports (interfaces). package-info.java: @NullMarked
    adapters/<system>/   one package per external system (filesystem, payments), implements core ports
    entrypoints/     main, CLI, controllers, jobs; wires adapters into use cases
  src/test/java/com/myapp/...           mirrors main; fakes of the ports live here
```

Anything else under `com/myapp/` that existed at adoption is a legacy module. A new source file outside the three layers fails the placement check. `package-info.java` with `@NullMarked` is created in each layer package; because JSpecify packages are not hierarchical, every package under a layer needs one too (research §4).

### ArchUnit rules (architecture, ADR 0015; generated into `.numenor/` from `numenor.json`, tagged `numenor-architecture`)

Production classes only (`DO_NOT_INCLUDE_TESTS`). `P` is the base package. Every rule ends in `.allowEmptyShould(true)`, because a freshly adopted project has only `package-info.java` in its layers.

1. **Direction.** `layeredArchitecture().consideringOnlyDependenciesInLayers()` with layers Core `P.core..`, Adapters `P.adapters..`, Entrypoints `P.entrypoints..`; Entrypoints `mayNotBeAccessedByAnyLayer()`, Adapters `mayOnlyBeAccessedByLayers("Entrypoints")`, Core `mayOnlyBeAccessedByLayers("Adapters", "Entrypoints")`.
2. **Core does not depend on the outside world.** `noClasses().that().resideInAPackage("P.core..").should().dependOnClassesThat().resideInAnyPackage(...)` over the categories in ADR 0015: persistence, web and servers, HTTP clients and RPC, the filesystem, and framework behaviour (transactions, security). Stereotype annotations and `org.slf4j` pass, and so do exactly `java.net.URI` and `java.io.Serializable`; the rest of `java.net` and `java.io`, `IOException` included, does not. The kit extends the list; projects do not.
3. **Adapters are independent.** `slices().matching("P.adapters.(*)..").should().notDependOnEachOther()`, and no class sits directly in `P.adapters`.
4. **No cycles** between the packages of core: `slices().matching("P.core.(*)..").should().beFreeOfCycles()`.
5. **Core does not depend on legacy code.** `noClasses().that().resideInAPackage("P.core..").should().dependOnClassesThat(resideInAPackage("P..").and(resideOutsideOfPackage("P.core..")))`. Rule 1 misses this, because it only considers the three layers.

Legacy code, outside the layers, is unconstrained by these rules, except that the core may not depend on it (rule 5). Adapters and entrypoints may call legacy code during a migration. A project's own architecture tests are left alone.

### What no tool can check: the Java page (about 350 words, within ADR 0006)

The page does not mention ArchUnit and does not repeat the principles page (comments say why, never what). It holds:

- **Types and data.** Records for data, `sealed` interfaces for variants. Validate external data once, at the adapter, into core types; the core trusts them. `@Nullable` is explicit; `Optional` is for return values only, never fields or parameters.
- **Errors.** Core throws unchecked exceptions named for the domain. Adapters catch `IOException`, `SQLException` and library exceptions and throw the core's, always with the cause. A checked exception never crosses a port. Catch only where you can act.
- **Design.** Constructor injection; no static singleton and no service locator. Composition over inheritance. Package-private by default; `public` is the surface other layers use. An interface only for a port. Time, randomness and the environment reach the core through a port (`Clock` and the like), not `Instant.now()` or `System.getenv`. In Spring, stereotype annotations on core classes are tolerated, but transactions, security and wiring belong to adapters and entrypoints.
- **Javadoc and suppressions.** Public types and the methods of ports and use cases state what callers depend on. A `@SuppressWarnings` names the check and carries a one-line comment saying why; a new one is a loosening a human approves.
- **Tests.** Names state behaviour. Hand-written fake of a port before Mockito. `@ParameterizedTest` for inputs of one behaviour. The same contract test runs against the fake and the adapter.

The shared hexagonal page gets one added line (the Java packages, `interface` ports, and ArchUnit as the tool that enforces the layers, next to import-linter and dependency-cruiser). The three pages for Java total about 1,300 words, roughly 2,000 tokens against the 3,000 budget (Python's set is about 1,250 words).

## 3. Check steps (Maven)

`.numenor/` integrity and marked-region check; the format check; `clean test-compile` with Error Prone and NullAway; `checkstyle:check`; the layer rules (`test -Dgroups=numenor-architecture`); the project's tests (`test -DexcludedGroups=numenor-architecture`); then the `@NullMarked` check of the layer packages, the stale-entry checks, module placement and the loosening guard. All run as `mvn -B -ntp -Pnumenor ...` (or `./mvnw` when the project has one) from the project folder. Generated sources under `target/generated-sources`, MapStruct's `*Impl` classes among them, are excluded from Error Prone and NullAway by flag and from Checkstyle by a `BeforeExecutionExclusionFileFilter`. A project's own ArchUnit dependency at an older version works next to the kit's.

- **Format.** `spotless:check` does not list every failing file. The list comes from a copy of the project folder without `target/`, committed in a throwaway git repository: run `spotless:apply` there and read the changed files (ADR 0014).
- **Compile.** `clean`, because an incremental build reports nothing for files it does not recompile. Flags: `-XDaddTypeAnnotationsToSymbol=true`, `-XepAllErrorsAsWarnings`, `-Xmaxwarns 10000`. The parser accepts `:[line,col]` and `:[line]`; any `[NullAway]` finding fails and is never baselined.
- **`@NullMarked`.** The kit itself checks that every package with `.java` files under a layer has a `package-info.java` marked `@NullMarked`, because NullAway skips an unmarked package without saying so.
- **Clean-up.** After the last Maven step, pass or fail, delete `target/test-classes/<base package>/NumenorArchitectureTest.class`; left behind, it can break the project's next plain build. Doing it right after the layer rules would be too early: the project's tests also run with the profile, which compiles the class again.

## 4. Loosening for Java

`.numenor/` or the marked `pom.xml` region differs from what the kit generates; a baseline grew; a layer's `@NullMarked` was removed; or a `.java` file gained `@SuppressWarnings` (any), `@SuppressFBWarnings`, `@NullUnmarked`, `// NOPMD`, `// CHECKSTYLE:` or `// spotless:off`. A named, reasoned suppression is still a loosening to approve, as in TypeScript.

## 5. Decisions

ADRs 0012 to 0015 hold them. A CI job for the check was decided against (ADR 0012). Still not built: Gradle, multi-module builds, SpotBugs and PMD.
