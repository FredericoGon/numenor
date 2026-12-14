# 10: Adopt in the TypeScript pilot

**What to build:** In the TypeScript pilot (a command-line tool in a subfolder of its repository), first move it to TypeScript 6.0 in a change of its own, then run `numenor init --typescript --pattern hexagonal` in its folder on an adoption-only branch and open a pull request. Review and merge it, and check that the pilot's check passes on its main.

**Blocked by:** 09

**Status:** done

- [x] The pilot runs TypeScript 6.0, and its own build and tests pass
- [x] The adoption pull request changes no source code, and the check passes on it
- [x] The pilot's debt report lists its baselines

**Notes:** Adopting 0.3.0 broke the pilot's own typecheck and build: its tsconfig extended the kit's stricter one. Fixed in 0.3.1 (the kit's tsconfig is used only by the check, ADR 0010), which the pilot adopted. Its check passes all 11 steps on main; the debt report lists 44 format, 933 lint, 116 type and 24 architecture entries.
