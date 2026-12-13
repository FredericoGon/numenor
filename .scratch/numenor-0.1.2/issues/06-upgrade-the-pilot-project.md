# 06: Upgrade the pilot project to 0.1.2

**What to build:** In the pilot project, run `numenor upgrade` to 0.1.2 on an upgrade-only branch and open a pull request. The new suppression rules' findings are baselined; the symlink fix removes the double-counted entries. Review and merge it, and check that the pilot's check passes on its main.

**Blocked by:** 05

**Status:** ready-for-human

- [ ] The upgrade's pull request changes only kit-owned files, baselines and dependency files, and its check passes
- [ ] The debt report lists the symlinked script once
