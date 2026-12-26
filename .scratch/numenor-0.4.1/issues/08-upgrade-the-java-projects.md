# 08: Upgrade the two Java projects to 0.4.1

**What to build:** In each Java project (named in its own repository, never here), run `numenor upgrade` on an upgrade-only branch and check it passes. In the second project, check that a Lombok `@NonNull` constructor now compiles. Record what was seen in Comments, with generic names.

**Blocked by:** 07

**Status:** done

- [ ] Both upgrades change only kit-owned files, baselines and dependency files, and their checks pass
- [ ] A Lombok `@NonNull` constructor compiles under the profile

## Comments

- Closed on 2026-12-26 without checking the upgrades, so the boxes stay unticked. Both projects are followed up outside this repository, and go straight to 0.5.1. The Lombok `@NonNull` fix itself is covered by the real-tools Java test and by the fresh install from npm of 0.5.0.
