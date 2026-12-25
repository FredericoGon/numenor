import { createHash } from "node:crypto";
import { join } from "node:path";
import { CHECK_LOG_PATH } from "./check-log.ts";
import { kitVersionFromReadme } from "./kit-readme.ts";
import { languageOf } from "./languages/language.ts";
import type { Git, Ports } from "./ports.ts";
import type { LanguageSettings } from "./settings.ts";

interface LooseningError {
  readonly status: "error";
  readonly message: string;
  readonly summary: string;
  /** What is wrong in the repository and how to fix it, when the guard can tell. */
  readonly cause?: string;
}

export type LooseningEvaluation =
  | { readonly status: "skipped"; readonly note: string }
  | LooseningError
  | { readonly status: "passed"; readonly approvedBy?: string; readonly count: number }
  | {
      readonly status: "failed";
      readonly loosenings: readonly string[];
      readonly baseBranch: string;
    };

export type BranchComparison =
  | { readonly status: "skipped"; readonly note: string }
  | LooseningError
  | {
      readonly status: "compared";
      readonly mergeBase: string;
      readonly loosenings: readonly string[];
      readonly approvedBy?: string;
    };

export function sortStrings(items: Iterable<string>): string[] {
  return [...items].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function looseningFingerprint(loosenings: readonly string[]): string {
  const sorted = sortStrings(loosenings);
  return createHash("sha256").update(JSON.stringify(sorted), "utf8").digest("hex");
}

function resolveBaseCommit(git: Git, root: string, baseBranch: string): string | undefined {
  return (
    git.resolveCommit(root, baseBranch) ??
    git.resolveCommit(root, `refs/remotes/origin/${baseBranch}`)
  );
}

function missingBaseCause(git: Git, root: string, baseBranch: string): string {
  if (git.currentBranch(root) === baseBranch) {
    return `"${baseBranch}" has no commit yet; the loosening guard passes once you commit`;
  }
  return `no base branch "${baseBranch}" for the loosening guard to compare with: fetch it (\`git fetch origin ${baseBranch}\`), create it (\`git branch ${baseBranch}\`), or set \`baseBranch\` in numenor.json to the branch you merge into`;
}

const KIT_README = ".numenor/README.md";
/**
 * True when the branch only upgrades the kit: the pinned kit version differs from the base
 * branch, and every changed file is kit-owned, a baseline, or a manifest or lock file.
 */
function isUpgradeOnly(
  ports: Ports,
  root: string,
  mergeBase: string,
  upgradeFiles: ReadonlySet<string>,
): boolean {
  const baseReadme = ports.git.showFile(root, mergeBase, KIT_README);
  const readmePath = join(root, KIT_README);
  if (baseReadme === undefined || !ports.fs.exists(readmePath)) return false;
  const baseVersion = kitVersionFromReadme(baseReadme);
  const currentVersion = kitVersionFromReadme(ports.fs.readText(readmePath));
  if (baseVersion === undefined || currentVersion === undefined || baseVersion === currentVersion) {
    return false;
  }
  return ports.git
    .changedFiles(root, mergeBase)
    .every(
      (file) => file.startsWith(".numenor/") || file === CHECK_LOG_PATH || upgradeFiles.has(file),
    );
}

const FINGERPRINT_LINE = /^Númenor-loosening:\s*(\S+)\s*$/;

function findApprovingAdr(
  ports: Ports,
  root: string,
  mergeBase: string,
  fingerprint: string,
): string | undefined {
  const entries = sortStrings(ports.fs.readDirectory(join(root, "docs/adr")));
  for (const entry of entries) {
    if (!entry.endsWith(".md")) continue;
    const relPath = `docs/adr/${entry}`;
    const absPath = join(root, relPath);
    if (ports.fs.isDirectory(absPath)) continue;
    if (ports.git.showFile(root, mergeBase, relPath) !== undefined) continue;
    const text = ports.fs.readText(absPath).replaceAll("\r\n", "\n");
    for (const line of text.split("\n")) {
      const match = FINGERPRINT_LINE.exec(line.normalize("NFC"));
      if (match?.[1] === fingerprint) return relPath;
    }
  }
  return undefined;
}

export function computeBranchLoosenings(
  ports: Ports,
  root: string,
  settings: LanguageSettings,
): BranchComparison {
  const baseBranch = settings.baseBranch;
  const baseCommit = resolveBaseCommit(ports.git, root, baseBranch);
  if (baseCommit === undefined) {
    return {
      status: "error",
      message: `Base branch "${baseBranch}" could not be found in git.`,
      summary: `base branch "${baseBranch}" not found`,
      cause: missingBaseCause(ports.git, root, baseBranch),
    };
  }

  const currentBranch = ports.git.currentBranch(root);
  const headCommit = ports.git.resolveCommit(root, "HEAD");
  if (
    currentBranch === baseBranch ||
    (currentBranch === undefined && headCommit !== undefined && headCommit === baseCommit)
  ) {
    return { status: "skipped", note: `on base branch "${baseBranch}"` };
  }

  if (headCommit === undefined) {
    return {
      status: "error",
      message: "HEAD does not point to a commit.",
      summary: "HEAD has no commit",
    };
  }

  const mergeBase = ports.git.mergeBase(root, headCommit, baseCommit);
  if (mergeBase === undefined) {
    return {
      status: "error",
      message: `Could not find a merge-base between HEAD and base branch "${baseBranch}".`,
      summary: `no merge-base with "${baseBranch}"`,
    };
  }

  if (ports.git.showFile(root, mergeBase, "numenor.json") === undefined) {
    return {
      status: "skipped",
      note: `base branch "${baseBranch}" has not adopted Númenor yet`,
    };
  }

  const language = languageOf(ports.languages, settings);
  const upgradeOnly = isUpgradeOnly(
    ports,
    root,
    mergeBase,
    new Set(language.upgradeFiles(ports, root)),
  );
  const found = language.looseningFindings(ports, root, settings, mergeBase, upgradeOnly);
  if (found.status === "error") return found;
  return withApproval(ports, root, mergeBase, sortStrings(new Set(found.loosenings)));
}

function withApproval(
  ports: Ports,
  root: string,
  mergeBase: string,
  loosenings: readonly string[],
): BranchComparison {
  if (loosenings.length === 0) {
    return { status: "compared", mergeBase, loosenings };
  }

  const fingerprint = looseningFingerprint(loosenings);
  const approvedBy = findApprovingAdr(ports, root, mergeBase, fingerprint);
  return approvedBy === undefined
    ? { status: "compared", mergeBase, loosenings }
    : { status: "compared", mergeBase, loosenings, approvedBy };
}

export function evaluateLooseningGuard(
  ports: Ports,
  root: string,
  settings: LanguageSettings,
): LooseningEvaluation {
  const branch = computeBranchLoosenings(ports, root, settings);
  if (branch.status === "skipped" || branch.status === "error") return branch;
  if (branch.loosenings.length === 0) {
    return { status: "passed", count: 0 };
  }
  if (branch.approvedBy !== undefined) {
    return { status: "passed", approvedBy: branch.approvedBy, count: branch.loosenings.length };
  }
  return {
    status: "failed",
    loosenings: branch.loosenings,
    baseBranch: settings.baseBranch,
  };
}
