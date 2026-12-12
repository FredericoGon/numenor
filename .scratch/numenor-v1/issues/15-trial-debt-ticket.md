# 15: Trial: an Isengard agent pays down debt in the pilot

**What to build:** Prove the whole loop (spec, "Release and upgrades", step 4). Write one small debt-reduction ticket in the pilot project from `numenor baseline --report` (for example, clean one file's lint entries, or move one legacy module into the layers) and run it with Isengard. Its pull request must pass `npm run check` with the baseline shrunk, and the agent must have followed the guidance section (run the check, no loosening).

**Blocked by:** 14

**Status:** ready-for-human

- [ ] The ticket's pull request passes `npm run check` and its baseline is smaller
- [ ] The run's records show the agent ran the check
- [ ] What the agent misread in the pages, if anything, is filed here as an idea or fixed in the pages
