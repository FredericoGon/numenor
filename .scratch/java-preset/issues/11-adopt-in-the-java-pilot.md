# 11: Adopt 0.4.0 in the Java pilot

**What to build:** Run `numenor init --java` on the first pilot (named in its own repository, never here), on a branch, as ADR 0008 did for the Python pilot. Record in this ticket's Comments the counts baselined, the refusals met, what the kit got wrong, and the fixes for 0.4.1. If `init` refuses because JSpecify or `<annotationProcessorPaths>` is missing (ADR 0012), the project adds it in a commit of its own before adopting. The pilot is also the test of the JDK 21 floor, the single-module limit, the AOSP format baseline and the Lombok and MapStruct setup.

**Blocked by:** 10

**Status:** ready-for-human

- [ ] The pilot's `npm run check` passes on the adoption branch
- [ ] Findings recorded here, with generic names only
