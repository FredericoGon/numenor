# 02: The guard explains an upgrade mixed with other changes

**What to build:** When a branch changes the kit version in `.numenor/README.md` and also changes files that an upgrade does not touch, the loosening guard still fails, but its text explains the real problem. Today `isUpgradeOnly` (`src/core/loosening.ts`) returns false for such a branch and nothing else knows that an upgrade was there.

The failed step prints, in this order:

- that the branch upgrades Númenor from one version to the other and also changes other files, naming the first three and counting the rest;
- what to do: put the upgrade on a branch of its own, merge it first, then bring this branch up to date;
- one line for all the `.numenor/` edits, with their count, in place of one line each;
- every other loosening, one per line as today. The "Undo the loosening" advice is printed only when there are any, and only about those.

Only the text changes. The guard fails and passes on the same branches as before, the loosenings behind the count and the fingerprint are the same, and `approve-loosening` behaves as it does now.

**Blocked by:** none

**Status:** done

- [x] A branch with an upgrade and one changed source file fails with both versions, the source file's name and the advice to use a separate branch, and without the advice to undo the `.numenor/` edits
- [x] A suppression comment added on that branch is still listed on its own line, with the undo advice
- [x] An upgrade-only branch passes, and a branch that edits `.numenor/` without a version change prints what it prints today
- [x] An approval recorded for a mixed branch before this change is still accepted
- [x] The tests cover Python, TypeScript and Java

## Comments

- Replaced `isUpgradeOnly` in `src/core/loosening.ts` with `inspectUpgrade`, which reports `{ fromVersion, toVersion, otherFiles }` (sorted) when `.numenor/README.md` changes the kit version and non-upgrade files changed too.
- Added `formatLooseningFailure` in `src/core/loosening.ts` and wired it into `src/core/check.ts`: it collapses `kit file: changed .numenor/...` entries into a single `.numenor/: N file(s) changed` line (omitted when none exist, as in Python where `.numenor/` edits are not recorded as loosenings), lists every other loosening as before, and prints the undo advice only when other loosenings are present.
- Left `loosenings`, the failure count, `looseningFingerprint`, and `approve-loosening` unchanged so pre-existing approvals for mixed branches continue to match.
