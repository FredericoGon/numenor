# 07: `numenor upgrade` for Java

**What to build:** Story 10. `upgrade` regenerates `.numenor/`, rewrites the marked pom region to the new pins, then runs the tools and adds the new violations the new version finds to the baselines, listing them, so upgrading never turns the check red. Refuses with uncommitted tracked changes other than the kit's own install, as now: the shared `upgrade` (`src/core/upgrade.ts`) already does this through `uncommittedChangesProblem`, so the Java code adds no check of its own. A pom whose marked region was edited by hand is rewritten and reported.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Upgrading from a fixture project pinned to an older kit rewrites exactly the kit-owned files and reports them
- [ ] A rule the new version adds, which the project breaks, goes into the baseline and the check passes
- [ ] A hand-edited marked region is restored and listed
- [ ] The loosening guard treats the upgrade branch as upgrade-only

