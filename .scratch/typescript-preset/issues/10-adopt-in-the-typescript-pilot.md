# 10: Adopt in the TypeScript pilot

**What to build:** In the TypeScript pilot (a command-line tool in a subfolder of its repository), first move it to TypeScript 6.0 in a change of its own, then run `numenor init --typescript --pattern hexagonal` in its folder on an adoption-only branch and open a pull request. Review and merge it, and check that the pilot's check passes on its main.

**Blocked by:** 09

**Status:** ready-for-human

- [ ] The pilot runs TypeScript 6.0, and its own build and tests pass
- [ ] The adoption pull request changes no source code, and the check passes on it
- [ ] The pilot's debt report lists its baselines
