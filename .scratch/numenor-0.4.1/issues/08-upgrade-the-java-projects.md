# 08: Upgrade the two Java projects to 0.4.1

**What to build:** In each Java project (named in its own repository, never here), run `numenor upgrade` on an upgrade-only branch and check it passes. In the second project, check that a Lombok `@NonNull` constructor now compiles. Record what was seen in Comments, with generic names.

**Blocked by:** 07

**Status:** ready-for-human

- [ ] Both upgrades change only kit-owned files, baselines and dependency files, and their checks pass
- [ ] A Lombok `@NonNull` constructor compiles under the profile
