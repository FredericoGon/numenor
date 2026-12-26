import { dirname, join } from "node:path";
import { failureDetail } from "../../failure-detail.ts";
import { checkTypescriptPlacement } from "./placement.ts";
import type { Ports, RunResult } from "../../ports.ts";
import type { StaleEntry } from "../../stale-entry.ts";
import type { LoggedRun, StaleBaselineKind, StaleReport, Step, StepRun } from "../language.ts";
import { serializeTypescriptSettings, type TypescriptSettings } from "./settings.ts";
import { typescriptKit } from "./kit.ts";
import { generateTypescriptNumenorDir } from "./kit-files.ts";
import { isRecord } from "../../toml-parse.ts";

const SUPPRESSIONS_FILE = "eslint-suppressions.json";
const SUPPRESSIONS_PRUNED_FILE = "eslint-suppressions.pruned.tmp.json";
const TYPES_FILE = ".numenor-baseline/types.json";
const PRETTIER_IGNORE = ".prettierignore";
export const TYPESCRIPT_BASELINE_FILES = [SUPPRESSIONS_FILE, PRETTIER_IGNORE, TYPES_FILE] as const;
const PRETTIER_UNBASELINED = ".numenor-prettierignore.tmp";
const BLOCK_START = "# >>> numenor baseline (managed by numenor: `numenor baseline --shrink`)";
const BLOCK_END = "# <<< numenor baseline";
const NPX = ["--no-install"];

/** The command that lists the files Prettier would change, ignoring only the given ignore files. */
/**
 * `--ignore-path` for the `.gitignore` of every folder above the project, up to the repository
 * root: Prettier reads only the project folder's own, so in a subfolder it would check files the
 * repository ignores (`dist/`, for example).
 */
export function ancestorGitignores(ports: Ports, root: string): string[] {
  const top = ports.git.topLevel(root);
  if (top === undefined) return [];
  const found: string[] = [];
  let folder = root;
  let up = "";
  while (folder !== top && dirname(folder) !== folder) {
    folder = dirname(folder);
    up = `../${up}`;
    if (ports.fs.exists(join(folder, ".gitignore"))) found.push("--ignore-path", `${up}.gitignore`);
  }
  return found;
}

function prettierListCommand(ports: Ports, root: string, ignoreFile: string): string[] {
  return [
    ...NPX,
    ...["prettier", "--list-different", ".", "--ignore-path", ".gitignore"],
    ...ancestorGitignores(ports, root),
    ...["--ignore-path", ignoreFile],
  ];
}

export const ESLINT_SUPPRESS_ALL = [...NPX, "eslint", ".", "--suppress-all"];
const ESLINT_PRUNE_ARGS = [
  ...NPX,
  "eslint",
  ".",
  "--prune-suppressions",
  "--suppressions-location",
  SUPPRESSIONS_PRUNED_FILE,
];
export const TSC_MEASURE = [
  ...[...NPX, "tsc", "--noEmit", "--pretty", "false"],
  ...["-p", ".numenor/tsconfig.json"],
];

/**
 * `tsc` without its type check. It still reports what stops it before that check, such as a syntax
 * error. Declaration output is off because its errors do not stop the type check.
 */
const TSC_PARSE_ONLY = [
  ...[...TSC_MEASURE, "--noCheck"],
  ...["declaration", "declarationMap", "emitDeclarationOnly", "isolatedDeclarations", "composite"]
    .map((option) => [`--${option}`, "false"])
    .flat(),
];

/** An error code's count per file: the type baseline, and what `tsc` reports. */
export type TypeCounts = Record<string, Record<string, number>>;

/** Rule counts per file, as in ESLint's suppressions file. */
export type LintCounts = Record<string, Record<string, number>>;

export class ToolFailure extends Error {}

function runOrFail(
  ports: Ports,
  root: string,
  command: string,
  args: readonly string[],
  okCodes: readonly number[] = [0, 1],
  runs?: LoggedRun[],
): RunResult {
  const run = ports.runner.run(command, args, root);
  runs?.push({ command: [command, ...args].join(" "), stdout: run.stdout, stderr: run.stderr });
  if (run.exitCode === null || !okCodes.includes(run.exitCode)) {
    const text = failureDetail(command, run);
    throw new ToolFailure(`\`${[command, ...args].join(" ")}\` failed:\n${text}`);
  }
  return run;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortedObject<T>(entries: Iterable<[string, T]>): Record<string, T> {
  return Object.fromEntries([...entries].sort(([a], [b]) => compare(a, b)));
}

const TSC_ERROR_LINE = /^(?:(.+?)\(\d+,\d+\): )?error (TS\d+):/;

function matchTscError(line: string): { readonly file: string; readonly code: string } | undefined {
  const match = TSC_ERROR_LINE.exec(line);
  if (match === null) return undefined;
  return {
    file: (match[1] ?? "").replaceAll("\\", "/").replace(/^\.\//, ""),
    code: match[2] ?? "",
  };
}

/** The error codes `tsc` printed, counted per file; an error without a file counts under "". */
export function parseTscOutput(output: string): TypeCounts {
  const counts: TypeCounts = {};
  for (const line of output.split(/\r?\n/)) {
    const matched = matchTscError(line);
    if (matched === undefined) continue;
    const perFile = (counts[matched.file] ??= {});
    perFile[matched.code] = (perFile[matched.code] ?? 0) + 1;
  }
  return counts;
}

/**
 * The lines of `tsc --pretty false` output for every file and error code in `uncovered`, including
 * the indented lines that follow and continue each matching error up to the next unindented line.
 */
export function uncoveredTscLines(output: string, uncovered: readonly UncoveredError[]): string[] {
  const wanted = new Map<string, Set<string>>();
  for (const { file, code } of uncovered) {
    let codes = wanted.get(file);
    if (codes === undefined) {
      codes = new Set();
      wanted.set(file, codes);
    }
    codes.add(code);
  }
  const kept: string[] = [];
  let keeping = false;
  for (const line of output.split(/\r?\n/)) {
    const matched = matchTscError(line);
    if (matched !== undefined) {
      keeping = wanted.get(matched.file)?.has(matched.code) ?? false;
      if (keeping) kept.push(line);
      continue;
    }
    if (keeping && /^[ \t]/.test(line)) {
      kept.push(line);
    } else {
      keeping = false;
    }
  }
  return kept;
}

function readJsonObject(ports: Ports, root: string, path: string): Record<string, unknown> {
  const file = join(root, path);
  if (!ports.fs.exists(file)) return {};
  try {
    const parsed: unknown = JSON.parse(ports.fs.readText(file));
    return isRecord(parsed) ? parsed : {};
  } catch {
    throw new ToolFailure(`${path} is not valid JSON`);
  }
}

function countsOf(
  value: unknown,
  pick: (item: unknown) => unknown,
): Record<string, Record<string, number>> {
  const result: Record<string, Record<string, number>> = {};
  if (!isRecord(value)) return result;
  for (const [file, items] of Object.entries(value)) {
    if (!isRecord(items)) continue;
    const perFile: Record<string, number> = {};
    for (const [key, item] of Object.entries(items)) {
      const count = pick(item);
      if (typeof count === "number") perFile[key] = count;
    }
    result[file] = perFile;
  }
  return result;
}

export function readTypescriptTypeBaseline(ports: Ports, root: string): TypeCounts {
  return countsOf(readJsonObject(ports, root, TYPES_FILE).files, (item) => item);
}

export function readTypescriptLintBaseline(ports: Ports, root: string): LintCounts {
  return countsOf(readJsonObject(ports, root, SUPPRESSIONS_FILE), (item) =>
    isRecord(item) ? item.count : undefined,
  );
}

/** The files listed between Númenor's markers in `.prettierignore`. */
export function readTypescriptFormatBaseline(ports: Ports, root: string): string[] {
  const path = join(root, PRETTIER_IGNORE);
  if (!ports.fs.exists(path)) return [];
  return splitBlock(ports.fs.readText(path)).inside;
}

function splitBlock(text: string): { before: string[]; inside: string[]; after: string[] } {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const start = lines.indexOf(BLOCK_START);
  const end = lines.indexOf(BLOCK_END, start + 1);
  if (start < 0 || end < 0) return { before: lines, inside: [], after: [] };
  return {
    before: lines.slice(0, start),
    inside: lines.slice(start + 1, end).filter((line) => line.trim() !== ""),
    after: lines.slice(end + 1),
  };
}

function writeFormatBaseline(ports: Ports, root: string, files: readonly string[]): void {
  const path = join(root, PRETTIER_IGNORE);
  const text = ports.fs.exists(path) ? ports.fs.readText(path) : "";
  const { before, after } = splitBlock(text);
  const block = files.length === 0 ? [] : [BLOCK_START, ...[...files].sort(compare), BLOCK_END];
  const lines = [...before, ...block, ...after];
  if (lines.length === 0) {
    if (ports.fs.exists(path)) ports.fs.writeText(path, "");
    return;
  }
  ports.fs.writeText(path, `${lines.join("\n")}\n`);
}

function writeTypeBaseline(ports: Ports, root: string, counts: TypeCounts): void {
  const files = sortedObject(
    Object.entries(counts)
      .filter(([, codes]) => Object.keys(codes).length > 0)
      .map(([file, codes]) => [file, sortedObject(Object.entries(codes))] as [string, unknown]),
  );
  const path = join(root, TYPES_FILE);
  if (Object.keys(files).length === 0) {
    ports.fs.remove(path);
    return;
  }
  ports.fs.writeText(path, `${JSON.stringify({ files }, null, 2)}\n`);
}

/** Rewrites a suppressions file in Númenor's standard layout: two-space JSON with a final newline. */
function normalizeSuppressions(ports: Ports, root: string, path: string): void {
  const file = join(root, path);
  if (!ports.fs.exists(file)) return;
  const text = ports.fs.readText(file);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ToolFailure(`${path} is not valid JSON`);
  }
  const normalized = `${JSON.stringify(parsed, null, 2)}\n`;
  if (normalized !== text) ports.fs.writeText(file, normalized);
}

function measureFormat(ports: Ports, root: string, runs?: LoggedRun[]): string[] {
  const path = join(root, PRETTIER_IGNORE);
  const ignoreText = ports.fs.exists(path) ? ports.fs.readText(path) : "";
  const { before, after } = splitBlock(ignoreText);
  const temp = join(root, PRETTIER_UNBASELINED);
  ports.fs.writeText(temp, `${[...before, ...after].join("\n")}\n`);
  try {
    const run = runOrFail(
      ports,
      root,
      "npx",
      prettierListCommand(ports, root, PRETTIER_UNBASELINED),
      [0, 1],
      runs,
    );
    return run.stdout
      .split(/\r?\n/)
      .map((line) => line.trim().replaceAll("\\", "/").replace(/^\.\//, ""))
      .filter((line) => line !== "");
  } finally {
    ports.fs.remove(temp);
  }
}

interface TypeMeasurement {
  readonly counts: TypeCounts;
  readonly run: RunResult;
}

/** `tsc` reports a configuration error without a file, or in the JSON file it read. */
function isConfigError(file: string): boolean {
  return file === "" || file.endsWith(".json");
}

function typesOf(run: RunResult): TypeMeasurement {
  if (run.exitCode === null || ![0, 1, 2].includes(run.exitCode)) {
    const detail = failureDetail("npx", run);
    throw new ToolFailure(
      `tsc --noEmit did not complete; type baseline could not be measured${detail === "" ? "" : `:\n${detail}`}`,
    );
  }
  const counts = parseTscOutput(run.stdout);
  if (run.exitCode !== 0 && Object.keys(counts).length === 0) {
    const detail = failureDetail("npx", run);
    throw new ToolFailure(
      `tsc --noEmit failed without reporting TypeScript errors; type baseline could not be measured${detail === "" ? "" : `:\n${detail}`}`,
    );
  }
  return { counts, run };
}

/**
 * Fails when `tsc` stopped before it checked the types: such a run does not show that an error it
 * leaves out is gone. Some configuration errors stop it (a missing config, a removed option), and
 * so does a syntax error in any source file, which hides the type errors of all the others.
 */
function requireTypesChecked(
  ports: Ports,
  root: string,
  { counts, run }: TypeMeasurement,
  runs?: LoggedRun[],
): void {
  if (run.exitCode === 0) return;
  if (Object.keys(counts).every(isConfigError)) {
    throw new ToolFailure(
      `tsc --noEmit reported only configuration errors, which can keep it from checking the source files; fix them first:\n${run.stdout.trim()}`,
    );
  }
  // Error codes do not tell: type errors and syntax errors share the TS1xxx range.
  const parsed = runOrFail(ports, root, "npx", TSC_PARSE_ONLY, [0, 1, 2], runs);
  if (Object.keys(typesOf(parsed).counts).every(isConfigError)) return;
  throw new ToolFailure(
    `tsc --noEmit stopped before it checked the types of any file, as it does on syntax errors; fix these errors first:\n${parsed.stdout.trim()}`,
  );
}

function measureTypes(ports: Ports, root: string, runs?: LoggedRun[]): TypeMeasurement {
  return typesOf(runOrFail(ports, root, "npx", TSC_MEASURE, [0, 1, 2], runs));
}

/** Entries of `baseline` that `now` no longer has, or has fewer of: file, code and surplus. */
function surplus(baseline: TypeCounts, now: TypeCounts): [string, string, number][] {
  const found: [string, string, number][] = [];
  for (const [file, codes] of Object.entries(baseline)) {
    for (const [code, count] of Object.entries(codes)) {
      const extra = count - (now[file]?.[code] ?? 0);
      if (extra > 0) found.push([file, code, extra]);
    }
  }
  return found;
}

export interface UncoveredError {
  readonly file: string;
  readonly code: string;
  /** How many more of this error the file has than the baseline records. */
  readonly extra: number;
}

/** The errors in `now` that the baseline does not cover. */
export function uncoveredErrors(baseline: TypeCounts, now: TypeCounts): UncoveredError[] {
  const found: UncoveredError[] = [];
  for (const [file, codes] of Object.entries(now)) {
    for (const [code, count] of Object.entries(codes)) {
      const extra = count - (baseline[file]?.[code] ?? 0);
      if (extra > 0) found.push({ file, code, extra });
    }
  }
  return found;
}

function lintStaleFromPruned(before: LintCounts, after: LintCounts): StaleEntry[] {
  const stale: StaleEntry[] = [];
  for (const [file, rules] of Object.entries(before)) {
    for (const [rule, count] of Object.entries(rules)) {
      if (count > (after[file]?.[rule] ?? 0)) stale.push({ kind: "lint", file, rule });
    }
  }
  return stale;
}

function readPrunedStale(ports: Ports, root: string): StaleEntry[] {
  const before = readTypescriptLintBaseline(ports, root);
  normalizeSuppressions(ports, root, SUPPRESSIONS_PRUNED_FILE);
  const after = countsOf(readJsonObject(ports, root, SUPPRESSIONS_PRUNED_FILE), (item) =>
    isRecord(item) ? item.count : undefined,
  );
  return lintStaleFromPruned(before, after);
}

function eslintFailureMessage(tool: string, command: string, run: RunResult): string {
  const reason =
    run.exitCode === null ? "could not be started" : `exit code ${String(run.exitCode)}`;
  const detail = failureDetail(tool, run);
  return `\`${command}\` failed (${reason})${detail === "" ? "" : `:\n${detail}`}`;
}

/**
 * Whether an `eslint --prune-suppressions` invocation did not complete linting (as opposed to
 * ESLint exiting 1 after printing lint errors), including `npx --no-install` exiting 1 when ESLint
 * is missing.
 */
function eslintDidNotComplete(run: RunResult): boolean {
  return (
    run.exitCode === null ||
    ![0, 1].includes(run.exitCode) ||
    (run.exitCode === 1 && run.stdout.trim() === "")
  );
}

/**
 * Runs the `eslint` check step. When the project has `eslint-suppressions.json`, copies it to a
 * temporary file and runs ESLint once with `--prune-suppressions`, carrying the stale-entry
 * result for the lint baseline step and always removing the copy afterwards.
 */
export function runEslintStep(ports: Ports, root: string, step: Step): StepRun {
  const original = join(root, SUPPRESSIONS_FILE);
  if (!ports.fs.exists(original)) return ports.runner.run(step.tool, step.args, root);
  const copy = join(root, SUPPRESSIONS_PRUNED_FILE);
  const command = [step.tool, ...ESLINT_PRUNE_ARGS].join(" ");
  ports.fs.writeText(copy, ports.fs.readText(original));
  try {
    const run = ports.runner.run(step.tool, ESLINT_PRUNE_ARGS, root);
    if (eslintDidNotComplete(run)) {
      return {
        ...run,
        command,
        stale: { stale: [], error: eslintFailureMessage(step.tool, command, run) },
      };
    }
    try {
      return { ...run, command, stale: { stale: readPrunedStale(ports, root) } };
    } catch (error) {
      if (error instanceof ToolFailure) {
        return { ...run, command, stale: { stale: [], error: error.message } };
      }
      throw error;
    }
  } finally {
    ports.fs.remove(copy);
  }
}

/**
 * Asks ESLint to prune a copy of the suppressions file; what the copy lost is stale. The copy is
 * written to the project's suppressions file only when `apply` is set.
 */
function pruneLint(ports: Ports, root: string, apply: boolean, runs?: LoggedRun[]): StaleEntry[] {
  const original = join(root, SUPPRESSIONS_FILE);
  if (!ports.fs.exists(original)) return [];
  const copy = join(root, SUPPRESSIONS_PRUNED_FILE);
  ports.fs.writeText(copy, ports.fs.readText(original));
  try {
    const run = runOrFail(ports, root, "npx", ESLINT_PRUNE_ARGS, [0, 1], runs);
    if (eslintDidNotComplete(run)) {
      throw new ToolFailure(
        eslintFailureMessage("npx", ["npx", ...ESLINT_PRUNE_ARGS].join(" "), run),
      );
    }
    const stale = readPrunedStale(ports, root);
    if (apply && stale.length > 0) ports.fs.writeText(original, ports.fs.readText(copy));
    return stale;
  } finally {
    ports.fs.remove(copy);
  }
}

function staleFormat(ports: Ports, root: string, runs?: LoggedRun[]): StaleEntry[] {
  const recorded = readTypescriptFormatBaseline(ports, root);
  if (recorded.length === 0) return [];
  const unformatted = new Set(measureFormat(ports, root, runs));
  return recorded
    .filter((file) => !unformatted.has(file))
    .map((file) => ({ kind: "format", file }));
}

function staleTypes(
  ports: Ports,
  root: string,
  recorded: TypeCounts,
  now: TypeMeasurement,
  runs?: LoggedRun[],
): StaleEntry[] {
  const stale = surplus(recorded, now.counts);
  if (stale.length > 0) requireTypesChecked(ports, root, now, runs);
  return stale.map(([file, code]) => ({ kind: "types" as const, file, rule: code }));
}

function staleTypesFor(
  ports: Ports,
  root: string,
  tscRun?: RunResult,
  runs?: LoggedRun[],
): StaleEntry[] {
  const recorded = readTypescriptTypeBaseline(ports, root);
  if (Object.keys(recorded).length === 0) return [];
  const now = tscRun === undefined ? measureTypes(ports, root, runs) : typesOf(tscRun);
  return staleTypes(ports, root, recorded, now, runs);
}

/**
 * The entries of one baseline (`lint`, `format` or `types`) that no longer match a violation.
 * `eslint` and `tsc` are not run again when the check already ran them: pass that step's result
 * as `stepRun`.
 */
export function findStaleTypescript(
  ports: Ports,
  root: string,
  kind: StaleBaselineKind,
  stepRun?: StepRun,
): StaleReport {
  const runs: LoggedRun[] = [];
  try {
    if (kind === "lint") {
      if (stepRun?.stale !== undefined) return { ...stepRun.stale, runs };
      return { stale: pruneLint(ports, root, false, runs), runs };
    }
    if (kind === "format") return { stale: staleFormat(ports, root, runs), runs };
    return { stale: staleTypesFor(ports, root, stepRun, runs), runs };
  } catch (error) {
    if (error instanceof ToolFailure) return { stale: [], error: error.message, runs };
    throw error;
  }
}

export interface TypescriptShrinkReport {
  readonly stale: readonly StaleEntry[];
  readonly error?: string;
}

/**
 * Removes the stale entries of all four baselines and returns what it removed. Every tool runs
 * before the first baseline is written, so a tool that fails leaves them all unchanged.
 */
export function shrinkTypescriptBaselines(
  ports: Ports,
  root: string,
  kitVersion: string,
  settings: TypescriptSettings,
): TypescriptShrinkReport {
  try {
    const recorded = readTypescriptTypeBaseline(ports, root);
    const now = measureTypes(ports, root);
    const types = staleTypes(ports, root, recorded, now);
    const format = staleFormat(ports, root);
    const lint = pruneLint(ports, root, true);
    if (format.length > 0) {
      const gone = new Set(format.map((entry) => entry.file));
      const kept = readTypescriptFormatBaseline(ports, root).filter((file) => !gone.has(file));
      writeFormatBaseline(ports, root, kept);
    }
    if (types.length > 0) {
      const next: TypeCounts = {};
      for (const [file, codes] of Object.entries(recorded)) {
        next[file] = Object.fromEntries(
          Object.entries(codes)
            .map(([code, count]) => [code, Math.min(count, now.counts[file]?.[code] ?? 0)] as const)
            .filter(([, count]) => count > 0),
        );
      }
      writeTypeBaseline(ports, root, next);
    }
    const missing = checkTypescriptPlacement(ports.fs, root, settings.legacyModules).stale;
    if (missing.length > 0) shrinkLegacyModules(ports, root, kitVersion, settings, missing);
    const architecture = missing.map((file) => ({ kind: "architecture" as const, file }));
    return { stale: [...lint, ...format, ...types, ...architecture] };
  } catch (error) {
    if (error instanceof ToolFailure) return { stale: [], error: error.message };
    throw error;
  }
}

function shrinkLegacyModules(
  ports: Ports,
  root: string,
  kitVersion: string,
  settings: TypescriptSettings,
  missing: readonly string[],
): void {
  const gone = new Set(missing);
  const next: TypescriptSettings = {
    ...settings,
    legacyModules: settings.legacyModules.filter((file) => !gone.has(file)),
  };
  ports.fs.writeText(join(root, "numenor.json"), serializeTypescriptSettings(next));
  const generated = generateTypescriptNumenorDir(kitVersion, typescriptKit(ports), next);
  const config = ".numenor/dependency-cruiser.cjs";
  const text = generated[config];
  if (text !== undefined) ports.fs.writeText(join(root, config), text);
}

export interface TypescriptBaselineCounts {
  readonly lint: number;
  readonly format: number;
  readonly types: number;
}

function total(counts: Record<string, Record<string, number>>): number {
  return Object.values(counts)
    .flatMap((codes) => Object.values(codes))
    .reduce((sum, count) => sum + count, 0);
}

/** Records today's violations in the three baselines (used by `init`). */
/**
 * ESLint writes its suppressions file in its own style whenever someone runs `--suppress-all`, so
 * Prettier must not check it: `.prettierignore` lists it, above Númenor's baseline block.
 */
function ignoreSuppressionsFile(ports: Ports, root: string): void {
  const path = join(root, PRETTIER_IGNORE);
  const text = ports.fs.exists(path) ? ports.fs.readText(path) : "";
  if (text.split("\n").some((line) => line.trim() === SUPPRESSIONS_FILE)) return;
  const separator = text === "" || text.endsWith("\n") ? "" : "\n";
  ports.fs.writeText(path, `${text}${separator}${SUPPRESSIONS_FILE}\n`);
}

/** Whether `tsc` only reported that the project has no source files yet, which hides nothing. */
function hasNoInputs(counts: TypeCounts): boolean {
  return Object.values(counts).every((codes) =>
    Object.keys(codes).every((code) => code === "TS18003"),
  );
}

export function recordTypescriptBaselines(ports: Ports, root: string): TypescriptBaselineCounts {
  ignoreSuppressionsFile(ports, root);
  runOrFail(ports, root, "npx", ESLINT_SUPPRESS_ALL);
  normalizeSuppressions(ports, root, SUPPRESSIONS_FILE);
  const format = measureFormat(ports, root);
  writeFormatBaseline(ports, root, format);
  const measured = measureTypes(ports, root);
  const types = measured.counts;
  if (!hasNoInputs(types)) requireTypesChecked(ports, root, measured);
  writeTypeBaseline(ports, root, types);
  return {
    lint: total(readTypescriptLintBaseline(ports, root)),
    format: format.length,
    types: total(types),
  };
}

function grew(
  before: Record<string, Record<string, number>>,
  after: Record<string, Record<string, number>>,
  label: string,
): string[] {
  const added: string[] = [];
  for (const [file, codes] of Object.entries(after)) {
    for (const [code, count] of Object.entries(codes)) {
      const extra = count - (before[file]?.[code] ?? 0);
      if (extra > 0)
        added.push(`${label}: ${file} ${code}${extra > 1 ? ` (${String(extra)} more)` : ""}`);
    }
  }
  return added;
}

/**
 * Adds what the installed tools find now to the three baselines and lists what was added, as one
 * line per entry. Existing entries stay; only `shrinkTypescriptBaselines` removes them.
 */
export function addNewTypescriptViolations(ports: Ports, root: string): string[] {
  const typesBefore = readTypescriptTypeBaseline(ports, root);
  const now = measureTypes(ports, root);
  const merged: TypeCounts = { ...typesBefore };
  for (const [file, codes] of Object.entries(now.counts)) {
    merged[file] = { ...merged[file] };
    for (const [code, count] of Object.entries(codes)) {
      merged[file][code] = Math.max(count, typesBefore[file]?.[code] ?? 0);
    }
  }
  const typeAdded = grew(typesBefore, merged, "type baseline");
  if (typeAdded.length > 0) requireTypesChecked(ports, root, now);

  const lintBefore = readTypescriptLintBaseline(ports, root);
  runOrFail(ports, root, "npx", ESLINT_SUPPRESS_ALL);
  normalizeSuppressions(ports, root, SUPPRESSIONS_FILE);
  const added = grew(lintBefore, readTypescriptLintBaseline(ports, root), "lint baseline");

  const recorded = readTypescriptFormatBaseline(ports, root);
  const newFiles = measureFormat(ports, root).filter((file) => !recorded.includes(file));
  if (newFiles.length > 0) writeFormatBaseline(ports, root, [...recorded, ...newFiles]);
  added.push(...[...newFiles].sort(compare).map((file) => `format baseline: ${file}`));

  if (typeAdded.length > 0) writeTypeBaseline(ports, root, merged);
  return [...added, ...typeAdded];
}
