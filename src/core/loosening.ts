import { createHash } from "node:crypto";
import { join } from "node:path";
import { kitVersionFromReadme } from "./kit-files.ts";
import type { Git, Ports } from "./ports.ts";
import type { Settings, TypescriptSettings } from "./settings.ts";
import { addedSuppressions } from "./suppressions.ts";
import { typescriptLoosenings as findTypescriptLoosenings } from "./typescript-loosening.ts";
import { type ReadFile } from "./typescript-loosening.ts";
import { isRecord, parseToml, type TomlTable } from "./toml-parse.ts";

export type LooseningEvaluation =
  | { readonly status: "skipped"; readonly note: string }
  | { readonly status: "error"; readonly message: string; readonly summary: string }
  | { readonly status: "passed"; readonly approvedBy?: string; readonly count: number }
  | {
      readonly status: "failed";
      readonly loosenings: readonly string[];
      readonly baseBranch: string;
    };

export type BranchComparison =
  | { readonly status: "skipped"; readonly note: string }
  | { readonly status: "error"; readonly message: string; readonly summary: string }
  | {
      readonly status: "compared";
      readonly mergeBase: string;
      readonly loosenings: readonly string[];
      readonly approvedBy?: string;
    };

interface Severity {
  readonly rank: number;
  readonly label: string;
}

const STRICT_RULE_DEFAULT: Severity = { rank: 3, label: "error" };

interface RuffSnapshot {
  readonly extend: string | undefined;
  readonly lintBaseline: ReadonlySet<string>;
  readonly formatBaseline: ReadonlySet<string>;
  readonly ignore: ReadonlySet<string>;
  readonly extendIgnore: ReadonlySet<string>;
  readonly perFileIgnores: ReadonlySet<string>;
}

interface BasedpyrightSnapshot {
  readonly extends: string | undefined;
  readonly typeCheckingMode: string | undefined;
  readonly ignore: ReadonlySet<string>;
  readonly rules: ReadonlyMap<string, Severity>;
  readonly envRules: ReadonlyMap<string, ReadonlyMap<string, Severity>>;
}

interface ProjectSnapshot {
  readonly pattern: string;
  readonly package: string;
  readonly legacyModules: ReadonlySet<string>;
  readonly ruff: RuffSnapshot;
  readonly basedpyright: BasedpyrightSnapshot;
  readonly typeBaseline: ReadonlyMap<string, ReadonlyMap<string, number>>;
}

export function sortStrings(items: Iterable<string>): string[] {
  return [...items].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function looseningFingerprint(loosenings: readonly string[]): string {
  const sorted = sortStrings(loosenings);
  return createHash("sha256").update(JSON.stringify(sorted), "utf8").digest("hex");
}

function stringList(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function addFileRulePairs(into: Set<string>, table: unknown): void {
  if (!isRecord(table)) return;
  for (const [pattern, rules] of Object.entries(table)) {
    for (const rule of stringList(rules)) {
      into.add(`${pattern}\0${rule}`);
    }
  }
}

function splitPair(encoded: string): [string, string] {
  const at = encoded.indexOf("\0");
  return at < 0 ? [encoded, ""] : [encoded.slice(0, at), encoded.slice(at + 1)];
}

function extractRuff(ruffTable: TomlTable): RuffSnapshot {
  const lint = isRecord(ruffTable.lint) ? ruffTable.lint : {};
  const format = isRecord(ruffTable.format) ? ruffTable.format : {};

  const lintBaseline = new Set<string>();
  addFileRulePairs(lintBaseline, lint["extend-per-file-ignores"]);
  addFileRulePairs(lintBaseline, ruffTable["extend-per-file-ignores"]);

  const perFileIgnores = new Set<string>();
  addFileRulePairs(perFileIgnores, lint["per-file-ignores"]);
  addFileRulePairs(perFileIgnores, ruffTable["per-file-ignores"]);

  return {
    extend: typeof ruffTable.extend === "string" ? ruffTable.extend : undefined,
    lintBaseline,
    formatBaseline: new Set(stringList(format.exclude)),
    ignore: new Set([...stringList(lint.ignore), ...stringList(ruffTable.ignore)]),
    extendIgnore: new Set([
      ...stringList(lint["extend-ignore"]),
      ...stringList(ruffTable["extend-ignore"]),
    ]),
    perFileIgnores,
  };
}

function parseRuleSeverity(value: unknown): Severity | undefined {
  if (value === false || value === "none") return { rank: 0, label: "none" };
  if (value === "information") return { rank: 1, label: "information" };
  if (value === "warning") return { rank: 2, label: "warning" };
  if (value === true || value === "error") return { rank: 3, label: "error" };
  return undefined;
}

function parseTypeCheckingMode(mode: string): Severity {
  switch (mode) {
    case "off":
      return { rank: 0, label: "off" };
    case "basic":
      return { rank: 1, label: "basic" };
    case "standard":
      return { rank: 2, label: "standard" };
    case "strict":
      return { rank: 3, label: "strict" };
    case "recommended":
      return { rank: 4, label: "recommended" };
    case "all":
      return { rank: 5, label: "all" };
    default:
      return { rank: -1, label: mode };
  }
}

function extractReportRules(table: TomlTable): Map<string, Severity> {
  const rules = new Map<string, Severity>();
  for (const [key, value] of Object.entries(table)) {
    if (!key.startsWith("report")) continue;
    const severity = parseRuleSeverity(value);
    if (severity !== undefined) rules.set(key, severity);
  }
  return rules;
}

function extractBasedpyright(table: TomlTable): BasedpyrightSnapshot {
  const envRules = new Map<string, Map<string, Severity>>();
  if (Array.isArray(table.executionEnvironments)) {
    for (const item of table.executionEnvironments) {
      if (!isRecord(item) || typeof item.root !== "string") continue;
      const rules = envRules.get(item.root) ?? new Map<string, Severity>();
      for (const [rule, severity] of extractReportRules(item)) rules.set(rule, severity);
      envRules.set(item.root, rules);
    }
  }
  return {
    extends: typeof table.extends === "string" ? table.extends : undefined,
    typeCheckingMode:
      typeof table.typeCheckingMode === "string" ? table.typeCheckingMode : undefined,
    ignore: new Set(stringList(table.ignore)),
    rules: extractReportRules(table),
    envRules,
  };
}

function normalizeBaselinePath(file: string): string {
  return file.replaceAll("\\", "/").replace(/^\.\//, "");
}

function readTypeBaselineCounts(
  raw: string | undefined,
): ReadonlyMap<string, ReadonlyMap<string, number>> | string {
  if (raw === undefined) return new Map();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return ".basedpyright/baseline.json is not valid JSON";
  }
  if (!isRecord(parsed)) return ".basedpyright/baseline.json is not a JSON object";
  const files = isRecord(parsed.files) ? parsed.files : {};
  const result = new Map<string, Map<string, number>>();
  for (const [rawPath, entries] of Object.entries(files)) {
    if (!Array.isArray(entries)) continue;
    const file = normalizeBaselinePath(rawPath);
    const counts = result.get(file) ?? new Map<string, number>();
    for (const entry of entries) {
      if (!isRecord(entry) || typeof entry.code !== "string") continue;
      counts.set(entry.code, (counts.get(entry.code) ?? 0) + 1);
    }
    if (counts.size > 0) result.set(file, counts);
  }
  return result;
}

function readSnapshot(readFile: ReadFile): ProjectSnapshot | string {
  const settingsRaw = readFile("numenor.json");
  if (settingsRaw === undefined) return "numenor.json not found";
  let settingsObj: unknown;
  try {
    settingsObj = JSON.parse(settingsRaw);
  } catch {
    return "numenor.json is not valid JSON";
  }
  if (
    !isRecord(settingsObj) ||
    typeof settingsObj.package !== "string" ||
    typeof settingsObj.pattern !== "string" ||
    !Array.isArray(settingsObj.legacyModules)
  ) {
    return "numenor.json is missing required fields";
  }

  const pyprojectText = readFile("pyproject.toml") ?? "";
  const pyproject = parseToml(pyprojectText);
  const tool = isRecord(pyproject.tool) ? pyproject.tool : {};

  const standaloneRuff = [".ruff.toml", "ruff.toml"].find((name) => readFile(name) !== undefined);
  const ruffTable =
    standaloneRuff !== undefined
      ? parseToml(readFile(standaloneRuff) ?? "")
      : isRecord(tool.ruff)
        ? tool.ruff
        : {};

  const pyrightJson = readFile("pyrightconfig.json");
  let pyrightTable: TomlTable;
  if (pyrightJson !== undefined) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(pyrightJson);
    } catch {
      return "pyrightconfig.json is not valid JSON";
    }
    if (!isRecord(parsed)) return "pyrightconfig.json is not a JSON object";
    pyrightTable = parsed;
  } else {
    pyrightTable = isRecord(tool.basedpyright) ? tool.basedpyright : {};
  }

  const typeBaseline = readTypeBaselineCounts(readFile(".basedpyright/baseline.json"));
  if (typeof typeBaseline === "string") return typeBaseline;

  return {
    pattern: settingsObj.pattern,
    package: settingsObj.package,
    legacyModules: new Set(stringList(settingsObj.legacyModules)),
    ruff: extractRuff(ruffTable),
    basedpyright: extractBasedpyright(pyrightTable),
    typeBaseline,
  };
}

function diffSnapshots(
  base: ProjectSnapshot,
  current: ProjectSnapshot,
  baselineGrowthAllowed: boolean,
): string[] {
  const loosenings: string[] = [];

  if (current.pattern !== base.pattern) {
    loosenings.push(
      `numenor.json: changed pattern from ${JSON.stringify(base.pattern)} to ${JSON.stringify(current.pattern)}`,
    );
  }
  if (current.package !== base.package) {
    loosenings.push(
      `numenor.json: changed package from ${JSON.stringify(base.package)} to ${JSON.stringify(current.package)}`,
    );
  }

  if (!baselineGrowthAllowed) {
    for (const encoded of current.ruff.lintBaseline) {
      if (!base.ruff.lintBaseline.has(encoded)) {
        const [file, rule] = splitPair(encoded);
        loosenings.push(`lint baseline: added ${file} ${rule}`);
      }
    }
    for (const file of current.ruff.formatBaseline) {
      if (!base.ruff.formatBaseline.has(file)) {
        loosenings.push(`format baseline: added ${file}`);
      }
    }
    for (const [file, codes] of current.typeBaseline) {
      const baseCodes = base.typeBaseline.get(file);
      for (const [code, count] of codes) {
        const baseCount = baseCodes?.get(code) ?? 0;
        for (let index = baseCount + 1; index <= count; index++) {
          const suffix = index === 1 ? "" : ` (#${String(index)})`;
          loosenings.push(`type baseline: added ${file} ${code}${suffix}`);
        }
      }
    }
    for (const mod of current.legacyModules) {
      if (!base.legacyModules.has(mod)) {
        loosenings.push(`architecture baseline: added ${mod}`);
      }
    }
  }

  if (base.ruff.extend !== undefined && current.ruff.extend !== base.ruff.extend) {
    loosenings.push(
      current.ruff.extend === undefined
        ? `ruff config: dropped extend ${JSON.stringify(base.ruff.extend)}`
        : `ruff config: changed extend from ${JSON.stringify(base.ruff.extend)} to ${JSON.stringify(current.ruff.extend)}`,
    );
  }
  for (const rule of current.ruff.ignore) {
    if (!base.ruff.ignore.has(rule)) {
      loosenings.push(`ruff config: added ignore ${JSON.stringify(rule)}`);
    }
  }
  for (const rule of current.ruff.extendIgnore) {
    if (!base.ruff.extendIgnore.has(rule)) {
      loosenings.push(`ruff config: added extend-ignore ${JSON.stringify(rule)}`);
    }
  }
  for (const encoded of current.ruff.perFileIgnores) {
    if (!base.ruff.perFileIgnores.has(encoded)) {
      const [pattern, rule] = splitPair(encoded);
      loosenings.push(`ruff config: added per-file-ignores ${pattern} ${JSON.stringify(rule)}`);
    }
  }

  if (
    base.basedpyright.extends !== undefined &&
    current.basedpyright.extends !== base.basedpyright.extends
  ) {
    loosenings.push(
      current.basedpyright.extends === undefined
        ? `basedpyright config: dropped extends ${JSON.stringify(base.basedpyright.extends)}`
        : `basedpyright config: changed extends from ${JSON.stringify(base.basedpyright.extends)} to ${JSON.stringify(current.basedpyright.extends)}`,
    );
  }
  for (const pattern of current.basedpyright.ignore) {
    if (!base.basedpyright.ignore.has(pattern)) {
      loosenings.push(`basedpyright config: added ignore ${JSON.stringify(pattern)}`);
    }
  }
  const baseMode = parseTypeCheckingMode(base.basedpyright.typeCheckingMode ?? "strict");
  const currentMode = parseTypeCheckingMode(current.basedpyright.typeCheckingMode ?? "strict");
  if (currentMode.rank < baseMode.rank) {
    loosenings.push(
      `basedpyright config: lowered typeCheckingMode from ${JSON.stringify(baseMode.label)} to ${JSON.stringify(currentMode.label)}`,
    );
  }
  for (const [rule, currentSev] of current.basedpyright.rules) {
    const baseSev = base.basedpyright.rules.get(rule) ?? STRICT_RULE_DEFAULT;
    if (currentSev.rank < baseSev.rank) {
      loosenings.push(
        `basedpyright config: lowered ${rule} from ${JSON.stringify(baseSev.label)} to ${JSON.stringify(currentSev.label)}`,
      );
    }
  }
  for (const [envRoot, currentEnv] of current.basedpyright.envRules) {
    const baseEnv = base.basedpyright.envRules.get(envRoot);
    for (const [rule, currentSev] of currentEnv) {
      const baseSev =
        baseEnv?.get(rule) ?? base.basedpyright.rules.get(rule) ?? STRICT_RULE_DEFAULT;
      if (currentSev.rank < baseSev.rank) {
        loosenings.push(
          `basedpyright config: lowered ${rule} (${envRoot}) from ${JSON.stringify(baseSev.label)} to ${JSON.stringify(currentSev.label)}`,
        );
      }
    }
  }

  return sortStrings(new Set(loosenings));
}

function resolveBaseCommit(git: Git, root: string, baseBranch: string): string | undefined {
  return (
    git.resolveCommit(root, baseBranch) ??
    git.resolveCommit(root, `refs/remotes/origin/${baseBranch}`)
  );
}

const KIT_README = ".numenor/README.md";
const UPGRADE_FILES = new Set([
  "numenor.json",
  ".basedpyright/baseline.json",
  "package.json",
  "package-lock.json",
  "pyproject.toml",
  "uv.lock",
  "eslint-suppressions.json",
  ".numenor-baseline/types.json",
  ".prettierignore",
]);

/**
 * True when the branch only upgrades the kit: the pinned kit version differs from the base
 * branch, and every changed file is kit-owned, a baseline, or a manifest or lock file.
 */
function isUpgradeOnly(ports: Ports, root: string, mergeBase: string): boolean {
  const baseReadme = ports.git.showFile(root, mergeBase, KIT_README);
  const readmePath = join(root, KIT_README);
  if (baseReadme === undefined || !ports.fs.exists(readmePath)) return false;
  const baseVersion = kitVersionFromReadme(baseReadme);
  const currentVersion = kitVersionFromReadme(ports.fs.readText(readmePath));
  if (baseVersion === undefined || currentVersion === undefined || baseVersion === currentVersion) {
    return false;
  }
  // a standalone Ruff config holds the lint and format baselines in place of pyproject.toml
  const ruffFile = [".ruff.toml", "ruff.toml"].find((file) => ports.fs.exists(join(root, file)));
  return ports.git
    .changedFiles(root, mergeBase)
    .every((file) => file.startsWith(".numenor/") || UPGRADE_FILES.has(file) || file === ruffFile);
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
  settings: Settings | TypescriptSettings,
): BranchComparison {
  const baseBranch = settings.baseBranch;
  const baseCommit = resolveBaseCommit(ports.git, root, baseBranch);
  if (baseCommit === undefined) {
    return {
      status: "error",
      message: `Base branch "${baseBranch}" could not be found in git.`,
      summary: `base branch "${baseBranch}" not found`,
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

  if (settings.language === "typescript") {
    const readBase: ReadFile = (relPath) => ports.git.showFile(root, mergeBase, relPath);
    const readCurrent: ReadFile = (relPath) => {
      const abs = join(root, relPath);
      return ports.fs.exists(abs) && !ports.fs.isDirectory(abs)
        ? ports.fs.readText(abs)
        : undefined;
    };
    const typescriptLoosenings = sortStrings(
      new Set([
        ...findTypescriptLoosenings(
          readBase,
          readCurrent,
          ports.git.changedFiles(root, mergeBase),
          isUpgradeOnly(ports, root, mergeBase),
        ),
        ...addedSuppressions(ports, root, mergeBase, "typescript"),
      ]),
    );
    return withApproval(ports, root, mergeBase, typescriptLoosenings);
  }

  const baseSnapshot = readSnapshot((relPath) => ports.git.showFile(root, mergeBase, relPath));
  if (typeof baseSnapshot === "string") {
    return {
      status: "error",
      message: `On base branch "${baseBranch}": ${baseSnapshot}.`,
      summary: baseSnapshot,
    };
  }

  const currentSnapshot = readSnapshot((relPath) => {
    const abs = join(root, relPath);
    return ports.fs.exists(abs) && !ports.fs.isDirectory(abs) ? ports.fs.readText(abs) : undefined;
  });
  if (typeof currentSnapshot === "string") {
    return {
      status: "error",
      message: `${currentSnapshot}.`,
      summary: currentSnapshot,
    };
  }

  const loosenings = sortStrings(
    new Set([
      ...diffSnapshots(baseSnapshot, currentSnapshot, isUpgradeOnly(ports, root, mergeBase)),
      ...addedSuppressions(ports, root, mergeBase),
    ]),
  );
  return withApproval(ports, root, mergeBase, loosenings);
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
  settings: Settings | TypescriptSettings,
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
