import { isAbsolute, join, relative } from "node:path";
import { generateNumenorDir } from "./kit-files.ts";
import { checkModulePlacement } from "./module-placement.ts";
import type { Ports } from "./ports.ts";
import { serializeSettings, type Settings } from "./settings.ts";
import {
  isFileEntry,
  readRuffBaselines,
  ruffConfigFor,
  UNBASELINED_CONFIG,
  unbaselinedRuffConfig,
  writeRuffBaselines,
  type RuffBaselines,
} from "./ruff-config.ts";

const UV_RUN = ["run", "--group", "numenor"];
const TYPE_BASELINE_FILE = ".basedpyright/baseline.json";
/** A baseline file that does not exist, which makes basedpyright ignore the real one. */
const NO_TYPE_BASELINE = ".basedpyright/none.json";

export const LINT_UNBASELINED = [
  ...UV_RUN,
  ...["ruff", "check", "--config", UNBASELINED_CONFIG, "--output-format", "json"],
];
export const FORMAT_UNEXCLUDED = [
  ...UV_RUN,
  ...["ruff", "format", "--check", "--config", UNBASELINED_CONFIG, "--output-format", "json"],
];
export const TYPES_UNBASELINED = [
  ...UV_RUN,
  ...["basedpyright", "--outputjson", "--baselinefile", NO_TYPE_BASELINE],
];
export const TYPES_WRITE_BASELINE = [...UV_RUN, "basedpyright", "--writebaseline"];

export type BaselineKind = "lint" | "format" | "types" | "architecture";

export interface StaleEntry {
  readonly kind: BaselineKind;
  readonly file: string;
  /** A rule code; absent for the format baseline. */
  readonly rule?: string;
}

export interface BaselineCounts {
  readonly lint: number;
  readonly format: number;
  readonly types: number;
}

export interface TypeEntry {
  readonly code: string;
  readonly range: { startColumn: number; endColumn: number; lineCount: number };
}
export interface TypeBaseline {
  files: Record<string, TypeEntry[]>;
}
interface Violations {
  readonly lint: Map<string, Set<string>>;
  readonly format: Set<string>;
  readonly types: Map<string, TypeFinding[]>;
}
interface TypeFinding {
  readonly code: string;
  readonly startColumn: number;
  readonly endColumn: number;
  readonly lineCount: number;
}

class ToolFailure extends Error {}

function relativePath(root: string, path: string): string {
  const rel = isAbsolute(path) ? relative(root, path) : path;
  return rel.replaceAll("\\", "/").replace(/^\.\//, "");
}

/**
 * The path of a file a tool reported, relative to the project root. A symlink is followed to its
 * real file when that file is inside the repository, so a file reached by two paths has one name.
 * A symlink to a file outside the repository keeps its own path.
 */
function reportedPath(ports: Ports, root: string, path: string): string {
  const own = relativePath(root, path);
  const realRoot = ports.fs.realPath(root);
  const real = ports.fs.realPath(isAbsolute(path) ? path : join(root, path));
  const rel = relative(realRoot, real);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return own;
  return relativePath("", rel);
}

function runJson(ports: Ports, root: string, args: readonly string[], okCodes: number[]): unknown {
  const run = ports.runner.run("uv", args, root);
  const command = ["uv", ...args].join(" ");
  if (run.exitCode === null || !okCodes.includes(run.exitCode)) {
    throw new ToolFailure(`\`${command}\` failed:\n${(run.stderr || run.stdout).trim()}`);
  }
  try {
    return JSON.parse(run.stdout);
  } catch {
    throw new ToolFailure(`\`${command}\` did not print JSON:\n${run.stdout.slice(0, 500)}`);
  }
}

interface RuffMessage {
  readonly code: string | null;
  readonly filename: string;
}

function ruffMessages(ports: Ports, root: string, args: readonly string[]): RuffMessage[] {
  const parsed = runJson(ports, root, args, [0, 1]);
  return Array.isArray(parsed) ? (parsed as RuffMessage[]) : [];
}

function measureLint(ports: Ports, root: string): Violations["lint"] {
  const lint = new Map<string, Set<string>>();
  for (const message of ruffMessages(ports, root, LINT_UNBASELINED)) {
    if (message.code === null) continue;
    const file = reportedPath(ports, root, message.filename);
    lint.set(file, (lint.get(file) ?? new Set()).add(message.code));
  }
  return lint;
}

function measureFormat(ports: Ports, root: string): Violations["format"] {
  const format = new Set<string>();
  for (const message of ruffMessages(ports, root, FORMAT_UNEXCLUDED)) {
    if (message.code === "unformatted") format.add(reportedPath(ports, root, message.filename));
  }
  return format;
}

function measureTypes(ports: Ports, root: string): Violations["types"] {
  const types = new Map<string, TypeFinding[]>();
  const seen = new Set<string>();
  const json = runJson(ports, root, TYPES_UNBASELINED, [0, 1]) as {
    generalDiagnostics?: {
      file: string;
      rule?: string;
      severity: string;
      range: {
        start: { line: number; character: number };
        end: { line: number; character: number };
      };
    }[];
  };
  for (const item of json.generalDiagnostics ?? []) {
    if (item.rule === undefined || (item.severity !== "error" && item.severity !== "warning")) {
      continue;
    }
    const file = reportedPath(ports, root, item.file);
    const list = types.get(file) ?? [];
    const finding = {
      code: item.rule,
      startColumn: item.range.start.character,
      endColumn: item.range.end.character,
      lineCount: item.range.end.line - item.range.start.line + 1,
    };
    const key = `${file}:${String(item.range.start.line)}:${JSON.stringify(finding)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(finding);
    types.set(file, list);
  }
  return types;
}

/** Runs `measure` with the project's Ruff baselines switched off through a temporary config. */
function withoutRuffBaselines<T>(ports: Ports, root: string, measure: () => T): T {
  const file = join(root, UNBASELINED_CONFIG);
  ports.fs.writeText(file, unbaselinedRuffConfig(ports, root, ruffConfigFor(ports, root)));
  try {
    return measure();
  } finally {
    ports.fs.remove(file);
  }
}

function measure(ports: Ports, root: string): Violations {
  return withoutRuffBaselines(ports, root, () => ({
    lint: measureLint(ports, root),
    format: measureFormat(ports, root),
    types: measureTypes(ports, root),
  }));
}

export function readTypeBaseline(ports: Ports, root: string): TypeBaseline {
  const path = join(root, TYPE_BASELINE_FILE);
  if (!ports.fs.exists(path)) return { files: {} };
  const parsed = JSON.parse(ports.fs.readText(path)) as Partial<TypeBaseline>;
  return { ...parsed, files: parsed.files ?? {} };
}

export function typeKey(file: string): string {
  return relativePath("", file);
}

/** The entries of a file's type baseline that match no current finding, grouped by code. */
function staleTypeEntries(
  entries: readonly TypeEntry[],
  findings: readonly TypeFinding[],
): TypeEntry[] {
  const stale: TypeEntry[] = [];
  const codes = new Set(entries.map((entry) => entry.code));
  for (const code of codes) {
    const wanted = entries.filter((entry) => entry.code === code);
    const present = findings.filter((finding) => finding.code === code);
    const unmatched = [...wanted];
    for (const finding of present) {
      const at = unmatched.findIndex(
        (entry) =>
          entry.range.startColumn === finding.startColumn &&
          entry.range.endColumn === finding.endColumn &&
          entry.range.lineCount === finding.lineCount,
      );
      if (at >= 0) unmatched.splice(at, 1);
    }
    const surplus = Math.max(0, wanted.length - present.length);
    stale.push(...unmatched.slice(unmatched.length - surplus));
  }
  return stale;
}

function staleFrom(baselines: RuffBaselines, types: TypeBaseline, found: Violations): StaleEntry[] {
  const stale: StaleEntry[] = [];
  for (const [file, rules] of baselines.lint) {
    for (const rule of rules) {
      if (found.lint.get(file)?.has(rule) !== true) stale.push({ kind: "lint", file, rule });
    }
  }
  for (const file of baselines.format) {
    if (!found.format.has(file)) stale.push({ kind: "format", file });
  }
  for (const [key, entries] of Object.entries(types.files)) {
    const file = typeKey(key);
    for (const entry of staleTypeEntries(entries, found.types.get(file) ?? [])) {
      stale.push({ kind: "types", file, rule: entry.code });
    }
  }
  return stale;
}

export interface StaleReport {
  readonly stale: readonly StaleEntry[];
  /** Set when a tool could not be run; the stale entries are then unknown. */
  readonly error?: string;
}

/** Entries in the three baselines that no longer match a violation. */
export function findStale(ports: Ports, root: string): StaleReport {
  try {
    const found = measure(ports, root);
    const ruff = readRuffBaselines(ports, root, ruffConfigFor(ports, root));
    return { stale: staleFrom(ruff, readTypeBaseline(ports, root), found) };
  } catch (error) {
    if (error instanceof ToolFailure) return { stale: [], error: error.message };
    throw error;
  }
}

/** Removes every stale entry from the baselines; returns what it removed. */
export function shrinkBaselines(
  ports: Ports,
  root: string,
  kitVersion: string,
  settings: Settings,
): StaleReport {
  try {
    const found = measure(ports, root);
    const config = ruffConfigFor(ports, root);
    const ruff = readRuffBaselines(ports, root, config);
    const types = readTypeBaseline(ports, root);
    const staleArch = checkModulePlacement(ports.fs, root, settings).stale;
    const stale: StaleEntry[] = [
      ...staleFrom(ruff, types, found),
      ...staleArch.map((mod) => ({ kind: "architecture" as const, file: mod })),
    ];

    const lint = new Map<string, string[]>();
    for (const [file, rules] of ruff.lint) {
      const kept = rules.filter((rule) => found.lint.get(file)?.has(rule) === true);
      if (kept.length > 0) lint.set(file, kept);
    }
    const format = ruff.format.filter((file) => found.format.has(file));
    if (stale.some((entry) => entry.kind === "lint" || entry.kind === "format")) {
      writeRuffBaselines(ports, root, config, { lint, format });
    }
    if (stale.some((entry) => entry.kind === "types")) {
      const files: Record<string, TypeEntry[]> = {};
      for (const [key, entries] of Object.entries(types.files)) {
        const drop = staleTypeEntries(entries, found.types.get(typeKey(key)) ?? []);
        const kept = entries.filter((entry) => !drop.includes(entry));
        if (kept.length > 0) files[key] = kept;
      }
      ports.fs.writeText(
        join(root, TYPE_BASELINE_FILE),
        `${JSON.stringify({ ...types, files }, null, 4)}\n`,
      );
    }
    if (staleArch.length > 0) {
      const removed = new Set(staleArch);
      const next: Settings = {
        ...settings,
        legacyModules: settings.legacyModules.filter((mod) => !removed.has(mod)),
      };
      ports.fs.writeText(join(root, "numenor.json"), serializeSettings(next));
      const importLinter = generateNumenorDir(kitVersion, ports.pythonKit(), next)[
        ".numenor/importlinter.toml"
      ];
      if (importLinter !== undefined) {
        ports.fs.writeText(join(root, ".numenor/importlinter.toml"), importLinter);
      }
    }
    return { stale };
  } catch (error) {
    if (error instanceof ToolFailure) return { stale: [], error: error.message };
    throw error;
  }
}

/** Records today's violations in the three baselines (used by `init`). */
export function recordBaselines(ports: Ports, root: string): BaselineCounts {
  const lint = new Map<string, string[]>();
  const { found, unformatted } = withoutRuffBaselines(ports, root, () => ({
    found: measureLint(ports, root),
    unformatted: measureFormat(ports, root),
  }));
  for (const [file, rules] of found) lint.set(file, [...rules].sort());
  const format = [...unformatted].filter(isFileEntry);
  writeRuffBaselines(ports, root, ruffConfigFor(ports, root), { lint, format });
  const write = ports.runner.run("uv", TYPES_WRITE_BASELINE, root);
  if (write.exitCode === null || write.exitCode > 1) {
    throw new ToolFailure(
      `\`uv ${TYPES_WRITE_BASELINE.join(" ")}\` failed:\n${write.stderr.trim()}`,
    );
  }
  const types = readTypeBaseline(ports, root);
  return {
    lint: [...lint.values()].reduce((sum, rules) => sum + rules.length, 0),
    format: format.length,
    types: Object.values(types.files).reduce((sum, entries) => sum + entries.length, 0),
  };
}

/**
 * Adds the violations the installed kit finds to the baselines and lists what was added, as one
 * line per entry. Existing entries stay; only `shrinkBaselines` removes them.
 */
export function addNewViolations(ports: Ports, root: string): string[] {
  const added: string[] = [];
  const config = ruffConfigFor(ports, root);
  const current = readRuffBaselines(ports, root, config);
  const { found, unformatted } = withoutRuffBaselines(ports, root, () => ({
    found: measureLint(ports, root),
    unformatted: measureFormat(ports, root),
  }));

  const lint = new Map<string, string[]>();
  for (const [file, rules] of current.lint) lint.set(file, [...rules]);
  for (const [file, rules] of [...found].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const recorded = lint.get(file) ?? [];
    for (const rule of [...rules].sort()) {
      if (recorded.includes(rule)) continue;
      recorded.push(rule);
      added.push(`lint baseline: ${file} ${rule}`);
    }
    lint.set(file, recorded);
  }
  const format = [...current.format];
  for (const file of [...unformatted].filter(isFileEntry).sort()) {
    if (format.includes(file)) continue;
    format.push(file);
    added.push(`format baseline: ${file}`);
  }
  if (added.length > 0) writeRuffBaselines(ports, root, config, { lint, format });

  const before = typeCounts(readTypeBaseline(ports, root));
  const write = ports.runner.run("uv", TYPES_WRITE_BASELINE, root);
  if (write.exitCode === null || write.exitCode > 1) {
    throw new ToolFailure(
      `\`uv ${TYPES_WRITE_BASELINE.join(" ")}\` failed:\n${write.stderr.trim()}`,
    );
  }
  for (const [key, count] of typeCounts(readTypeBaseline(ports, root))) {
    const extra = count - (before.get(key) ?? 0);
    if (extra > 0)
      added.push(`type baseline: ${key}${extra > 1 ? ` (${String(extra)} entries)` : ""}`);
  }
  return added;
}

/** Entries per "file code" in a type baseline. */
function typeCounts(baseline: TypeBaseline): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [file, entries] of Object.entries(baseline.files)) {
    for (const entry of entries) {
      const key = `${typeKey(file)} ${entry.code}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return counts;
}

export function describeStale(entry: StaleEntry): string {
  if (entry.kind === "lint")
    return `lint baseline: ${entry.file} ${entry.rule ?? ""} (no violation)`;
  if (entry.kind === "format") return `format baseline: ${entry.file} (already formatted)`;
  if (entry.kind === "architecture")
    return `architecture baseline: ${entry.file} (module no longer exists)`;
  return `type baseline: ${entry.file} ${entry.rule ?? ""} (no matching error)`;
}

export { ToolFailure };
