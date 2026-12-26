# 13: A CI job for the check

**What to build:** A project whose CI runs its own fixed Maven command never activates the `numenor` profile there. Decide whether a separate workflow file (Node, a JDK 21, access to the kit's Maven plugins) is the right way to run the check in CI, then write it and a short page in `docs/` on adding it. Not a change to the project's existing pipeline.

**Blocked by:** 11

**Status:** done

- [x] The decision on a separate workflow file is recorded here
- [ ] A workflow runs `npm run check` on pull requests into the base branch

## Comments

- Decided on 2026-12-26: no CI job, so no workflow and no page were written, and the second box stays unticked. A separate workflow is one more pipeline to maintain in every project. Isengard already runs the check before it opens a pull request, from `"check": ["npm run check"]` in the project's `.isengard/config.json`, the same way on every computer. Outside Isengard, the project's guidance section tells agents to run it. ADR 0012 records the decision.
- Not seen yet: Isengard running the check in a Java project. Its sandbox needs JDK 21, Maven and access to the Maven plugins.
