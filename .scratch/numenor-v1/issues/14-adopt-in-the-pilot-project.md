# 14: Adopt Númenor in the pilot project

**What to build:** The pilot project (a Python command-line project already run through Isengard) adopts 0.1.0 on a branch `numenor-0.1.0` (spec, "Release and upgrades", step 3): `npm install -D --save-exact @fredericogon/numenor@0.1.0`, `npx --no numenor init --python --pattern hexagonal --package <name>`, then its `docs/coding-standards.md` is trimmed of rules that repeat the kit, and the change goes through a pull request the maintainer reviews and merges. Anything surprising goes back to this repo as an idea issue, worded without the pilot's name.

**Blocked by:** 13

**Status:** ready-for-human

- [ ] `npm run check` passes on the branch and after the merge
- [ ] The adoption ADR and the guidance section are in the pilot's repo
- [ ] Findings are filed here as idea issues, if any
