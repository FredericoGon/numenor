# 06: Java loosening guard

**What to build:** Spec "Loosening"; story 8; ADR 0014. Against the base branch's merge-base, the guard fails on: a changed `.numenor/` file or marked pom region, a grown baseline, a removed `@NullMarked` in a layer's `package-info.java`, and an added `@SuppressWarnings` (every one), `@SuppressFBWarnings`, `@NullUnmarked`, `// NOPMD`, `// CHECKSTYLE:` or `// spotless:off` in a `.java` file. A suppression is identified by file and text, so moving one is not a loosening. `numenor approve-loosening --reason` works as for the other languages, and an upgrade-only change is exempt, as now.

**Blocked by:** 05

**Status:** done

- [x] Each loosening above fails the guard with a line naming it; an unrelated change passes
- [x] An added `-nowarn` compiler argument in `pom.xml` (`<compilerArgument>` or an `<arg>` in `<compilerArgs>`) fails the guard: it hides every Error Prone and NullAway warning from the compile step while Maven exits 0 (found in ticket 04's review)
- [x] Moving an existing suppression to another line passes
- [x] `approve-loosening` records the ADR and the guard then passes
- [x] Tested against throwaway git repos with real git and replayed tool output

## Comments

- **Java loosening implementation (`src/core/languages/java/loosening.ts`, `src/core/languages/java/index.ts`):** added `javaLoosenings`, `findJavaSuppressions`, and `javaLooseningFindings`, wired into `javaLanguage.looseningFindings`. Checks `.numenor/` edits, marked `pom.xml` profile changes/removal, format/lint/architecture baseline growth, `numenor.json` `package` changes, removed `@NullMarked` in layer `package-info.java` files, added `-nowarn` compiler arguments in `pom.xml`, and added Java suppressions via the shared `addedSuppressions` helper.
- **Upgrade-only exemption (`UPGRADE_FILES`):** added `package.json` and `package-lock.json` to Java's `UPGRADE_FILES` (matching Python and TypeScript) so an upgrade-only branch updating `@fredericogon/numenor` is properly recognized by `isUpgradeOnly`. Upgrade-only branches exempt `.numenor/`, the marked `pom.xml` profile, and baseline growth, while still catching added `-nowarn`, removed `@NullMarked`, `package` changes, or any `.java` source changes.
- **`@NullMarked` deletion handling:** removing `@NullMarked` from a layer `package-info.java` or deleting any top-level layer's `package-info.java` (`core`, `adapters`, `entrypoints`) always fails; deleting a subpackage's `package-info.java` fails if `.java` files remain in that directory, while deleting an entire obsolete subpackage does not trigger a false positive.
- **`-nowarn` detection in `pom.xml`:** strips XML comments and unwraps CDATA sections before counting `-nowarn` in `<compilerArgument>`, child elements of `<compilerArgs>` (`<arg>`, `<compilerArg>`, etc.), and `<nowarn>` inside deprecated `<compilerArguments>`, so XML comments cannot mask `-nowarn` and non-compiler `<arg>` elements are ignored.
- **Java suppression scanner:** single-pass scanner ignores string literals, char literals, text blocks, and non-suppression comments when matching `@SuppressWarnings` (every one), `@SuppressFBWarnings`, and `@NullUnmarked` (including package-qualified and multi-line forms), and matches `// NOPMD`, `// CHECKSTYLE:`, and `// spotless:off` (plus block-comment equivalents), normalizing whitespace so moving or re-indenting an existing suppression passes.
- **Review fixes (tried on real Maven projects):** suppressions are compared without the spacing that Spotless changes, so running `spotless:apply` on a legacy file is no longer reported. The guard also reports the other settings that let the compile step pass with its warnings hidden: `<showWarnings>` that is not `true`, or `combine.self="override"` on `<configuration>` or `<compilerArgs>`, inside a `maven-compiler-plugin` `<execution>` (at plugin level the kit's profile wins, so those are allowed); `-nowarn` through a property; any of these in a parent pom in the same repository; and an added `@Generated`, which makes Error Prone skip the class. The pom part is in `src/core/languages/java/pom-loosening.ts`.
