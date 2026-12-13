# 15: Trial: an Isengard agent pays down debt in the pilot

**What to build:** Prove the whole loop (spec, "Release and upgrades", step 4). Write one small debt-reduction ticket in the pilot project from `numenor baseline --report` (for example, clean one file's lint entries, or move one legacy module into the layers) and run it with Isengard. Its pull request must pass `npm run check` with the baseline shrunk, and the agent must have followed the guidance section (run the check, no loosening).

**Blocked by:** 14

**Status:** done

- [x] The ticket's pull request passes `npm run check` and its baseline is smaller
- [x] The run's records show the agent ran the check
- [x] What the agent misread in the pages, if anything, is filed here as an idea or fixed in the pages

## Comments

- Trial ticket in the pilot: clear the 10 baseline entries of one test file (format, missing annotations, the matching type errors), from `numenor baseline --report`. Isengard ran it on Claude Code; the pull request was reviewed and merged on 2026-12-13.
- The branch passed `npm run check` (all 11 steps) and the overall debt went from 395 to 385; only the test file and the two baselines changed. The implementer ran `npm run check` and `baseline --report`/`--shrink` itself, and nobody ran `approve-loosening`.
- The pages were followed: the agent annotated with the narrowest types the test data allowed, using `dict[str, Any]` only where it mirrors the declared return type of the function under test, which it explained in the ticket.
- Setup needed in the pilot: Isengard's `setup` runs `npm install` so the sandbox has the `numenor` binary, and `.sandcastle/.env` sets `UV_LINK_MODE=copy`.
- Finding filed as idea #15 (a symlinked file's debt is counted twice). An Isengard-side finding (a retro lesson committed on the ticket branch, which the reviewer had to revert) went to Isengard's setup-issue inbox.
