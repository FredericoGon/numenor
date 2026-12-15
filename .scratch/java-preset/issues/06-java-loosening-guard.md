# 06: Java loosening guard

**What to build:** Spec "Loosening"; story 8; ADR 0014. Against the base branch's merge-base, the guard fails on: a changed `.numenor/` file or marked pom region, a grown baseline, a removed `@NullMarked` in a layer's `package-info.java`, and an added `@SuppressWarnings` (every one), `@SuppressFBWarnings`, `@NullUnmarked`, `// NOPMD`, `// CHECKSTYLE:` or `// spotless:off` in a `.java` file. A suppression is identified by file and text, so moving one is not a loosening. `numenor approve-loosening --reason` works as for the other languages, and an upgrade-only change is exempt, as now.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Each loosening above fails the guard with a line naming it; an unrelated change passes
- [ ] An added `-nowarn` compiler argument in `pom.xml` (`<compilerArgument>` or an `<arg>` in `<compilerArgs>`) fails the guard: it hides every Error Prone and NullAway warning from the compile step while Maven exits 0 (found in ticket 04's review)
- [ ] Moving an existing suppression to another line passes
- [ ] `approve-loosening` records the ADR and the guard then passes
- [ ] Tested against throwaway git repos with real git and replayed tool output

