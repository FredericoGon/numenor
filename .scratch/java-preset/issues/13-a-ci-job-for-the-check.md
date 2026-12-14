# 13: A CI job for the check

**What to build:** A project whose CI runs its own fixed Maven command never activates the `numenor` profile there. Decide whether a separate workflow file (Node, a JDK 21, access to the kit's Maven plugins) is the right way to run the check in CI, then write it and a short page in `docs/` on adding it. Not a change to the project's existing pipeline.

**Blocked by:** 11

**Status:** needs-info

- [ ] The decision on a separate workflow file is recorded here
- [ ] A workflow runs `npm run check` on pull requests into the base branch
