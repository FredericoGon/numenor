# 07: `numenor upgrade` for Java

**What to build:** Story 10. `upgrade` regenerates `.numenor/`, rewrites the marked pom region to the new pins, then runs the tools and adds the new violations the new version finds to the baselines, listing them, so upgrading never turns the check red. The exception is NullAway findings, which are never baselined (ADR 0014): `upgrade` lists them and says to fix them on a separate branch first. Refuses with uncommitted tracked changes other than the kit's own install, as now: the shared `upgrade` (`src/core/upgrade.ts`) already does this through `uncommittedChangesProblem`, so the Java code adds no check of its own. A pom whose marked region was edited by hand is rewritten and reported.

**Blocked by:** 05

**Status:** done

- [x] Upgrading from a fixture project pinned to an older kit rewrites exactly the kit-owned files and reports them
- [x] A rule the new version adds, which the project breaks, goes into the baseline and the check passes
- [x] A hand-edited marked region is restored and listed
- [x] The loosening guard treats the upgrade branch as upgrade-only

## Comments

- **Java upgrade (`src/core/languages/java/upgrade.ts`, `src/core/languages/java/index.ts`):** added `upgradeJava` and wired it into `javaLanguage.upgrade`. Validates `pom.xml` and computes the updated marked region before mutating `.numenor/`, so a missing or malformed marker region fails without leaving partial changes behind. Rewrites `.numenor/` via `rewriteKitFolder` and updates `pom.xml` only when the marked region differs, reporting `"pom.xml (numenor profile)"` (including when restoring a hand-edited marked region on the same kit version).
- **Marked pom replacement (`src/core/languages/java/pom-text.ts`):** added `replaceMarkedProfile`, which replaces the single `<!-- numenor:start --> ... <!-- numenor:end -->` region with `expectedMarkedRegion` while preserving tabs/spaces, CRLF/LF line endings, comments, and all surrounding XML intact, and throws `Refusal` when markers are missing, duplicated, or out of order.
- **Additive baseline update (`src/core/languages/java/baselines.ts`):** extracted `measureJavaViolations` (shared by `recordJavaBaselines` and `addNewJavaViolations`) and added `addNewJavaViolations`. Keeps existing baseline entries intact (never shrinks; only `baseline --shrink` removes stale entries), adds new format files and grown/new Error Prone + Checkstyle counts, never baselines `[NullAway]` findings (ADR 0014), and deletes `NumenorArchitectureTest.class` in `finally` on both pass and failure (ADR 0012).
- **NullAway findings (review fix):** `addNewJavaViolations` returns them apart from what it baselined, and `upgradeReport` lists them as violations the check will fail on. Before, `upgrade` said nothing about them and the next check failed.
- **Shared upgrade report (`src/core/upgrade-support.ts`):** made `upgradeReport`'s `lock` parameter optional (`string | undefined`) so Maven projects omit the lockfile line while Python (`uv.lock`) and TypeScript (`package-lock.json`) output stay unchanged.
- **Tests (`test/upgrade-java.test.ts`):** covers `replaceMarkedProfile` (tabs, comments, CRLF, invalid markers), `addNewJavaViolations` (additive merge, NullAway exclusion, arch test cleanup on pass/fail), and end-to-end `numenor upgrade` against throwaway git repos using real captured Java tool outputs and the `tab-comments-pom` fixture (kit-owned file diffs, baseline growth + `check` passing, hand-edited marked region restoration, upgrade-only loosening guard pass and source-change fail, uncommitted kit install vs other tracked changes, subfolder with `./mvnw`).

