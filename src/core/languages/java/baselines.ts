import { dirname, isAbsolute, join, relative } from "node:path";
import { failureDetail } from "../../failure-detail.ts";
import { Refusal } from "../../init-support.ts";
import type { FileSystem, Ports, RunResult } from "../../ports.ts";
import { serializeSettings } from "../../settings.ts";
import type { StaleEntry } from "../../stale-entry.ts";
import { isRecord } from "../../toml-parse.ts";
import type { StaleBaselineKind, StaleReport, StepRun } from "../language.ts";
import { checkJavaPlacement } from "./placement.ts";
import { parentRelativePath } from "./pom-text.ts";
import { javaPackagePath, type JavaSettings } from "./settings.ts";

export const JAVA_STEP_NAMES = {
  format: "spotless",
  compile: "clean test-compile",
  checkstyle: "checkstyle:check",
  architecture: "archunit",
  tests: "mvn test",
  nullMarked: "layer packages are @NullMarked",
} as const;

export const MAVEN_PREFIX = ["-B", "-ntp", "-Pnumenor"] as const;
export const JAVA_FORMAT_BASELINE = ".numenor-baseline/format.json";
export const JAVA_LINT_BASELINE = ".numenor-baseline/lint.json";
export const CHECKSTYLE_REPORT = "target/checkstyle-result.xml";
export const NULLAWAY_CHECK = "NullAway";

const COPY_EXCLUDES = ["target", ".git", "node_modules"] as const;
export const CHECKSTYLE_PREFIX = "checkstyle:";
export const ERRORPRONE_PREFIX = "errorprone:";

/** Rule violation counts per project-relative file path (Checkstyle and Error Prone). */
export type JavaLintCounts = Record<string, Record<string, number>>;

export interface CompilerDiagnostic {
  readonly file: string;
  readonly line: number;
  readonly column?: number;
  readonly check: string;
  readonly message: string;
}

export interface UncoveredViolation {
  readonly file: string;
  readonly rule: string;
  /** How many more of this rule the file has than the baseline records. */
  readonly extra: number;
}

export interface JavaBaselineCounts {
  readonly format: number;
  readonly lint: number;
  readonly filesWritten: readonly string[];
}

export class JavaToolFailure extends Error {}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortedObject<T>(entries: Iterable<[string, T]>): Record<string, T> {
  return Object.fromEntries([...entries].sort(([a], [b]) => compare(a, b)));
}

/** The Maven executable to run in `root`: `./mvnw` when the project has one, else `mvn`. */
export function mavenCommand(ports: Ports, root: string): string {
  return ports.fs.exists(join(root, "mvnw")) ? "./mvnw" : "mvn";
}

/** Path to the compiled kit architecture test class that must be removed after Maven runs (ADR 0012). */
export function compiledArchitectureTestPath(root: string, basePackage: string): string {
  return join(
    root,
    "target/test-classes",
    javaPackagePath(basePackage),
    "NumenorArchitectureTest.class",
  );
}

export function cleanupCompiledArchitectureTest(
  fs: FileSystem,
  root: string,
  settings: JavaSettings,
): void {
  fs.remove(compiledArchitectureTestPath(root, settings.package));
}

/** Normalizes a tool-reported file path to a forward-slash path relative to `root`. */
export function toProjectRelativePath(fs: FileSystem, root: string, filePath: string): string {
  const stripTrailing = (path: string) => path.replaceAll("\\", "/").replace(/\/+$/, "");
  const normalizedFile = filePath.replaceAll("\\", "/");
  const normalizedRoot = stripTrailing(root);
  if (normalizedFile.startsWith(`${normalizedRoot}/`)) {
    return normalizedFile.slice(normalizedRoot.length + 1);
  }
  if (!isAbsolute(filePath) && !/^[A-Za-z]:\//.test(normalizedFile)) {
    return normalizedFile.replace(/^\.\//, "");
  }
  const realRoot = stripTrailing(fs.realPath(root));
  const realFile = fs.realPath(filePath).replaceAll("\\", "/");
  if (realFile.startsWith(`${realRoot}/`)) {
    return realFile.slice(realRoot.length + 1);
  }
  const rel = relative(root, filePath).replaceAll("\\", "/");
  if (rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)) return rel;
  return normalizedFile;
}

/**
 * Error Prone and NullAway print diagnostics as warnings with `[CheckName]` after `:[line,col]` or
 * `:[line]`. Check names start with an uppercase letter, which separates them from `javac` `-Xlint`
 * categories (`[deprecation]`, `[unchecked]`).
 */
const DIAGNOSTIC_LINE =
  /^(?:\[(?:WARNING|ERROR)\]\s+)?(.+?\.java):\[(\d+)(?:,(\d+))?\]\s+\[([A-Z][A-Za-z0-9_]*)\](?:\s+(.*))?$/;

/** One line for a report: `<file>:[<line>,<column>] [<check>] <message>`. */
export function describeDiagnostic(diagnostic: CompilerDiagnostic): string {
  const { file, line, column, check, message } = diagnostic;
  const position = column === undefined ? String(line) : `${String(line)},${String(column)}`;
  return `${file}:[${position}] [${check}]${message === "" ? "" : ` ${message}`}`;
}

function matchCompilerDiagnostic(line: string): CompilerDiagnostic | undefined {
  const match = DIAGNOSTIC_LINE.exec(line);
  if (match === null) return undefined;
  const [, file = "", lineText = "", columnText, check = "", message = ""] = match;
  return {
    file,
    line: Number(lineText),
    ...(columnText === undefined ? {} : { column: Number(columnText) }),
    check,
    message,
  };
}

/** Parses Error Prone and NullAway diagnostics from Maven compiler output. */
export function parseCompilerDiagnostics(output: string): CompilerDiagnostic[] {
  const found: CompilerDiagnostic[] = [];
  for (const line of output.split(/\r?\n/)) {
    const matched = matchCompilerDiagnostic(line);
    if (matched !== undefined) found.push(matched);
  }
  return found;
}

/**
 * The lines of Maven compiler output for every uncovered Error Prone diagnostic and every
 * `[NullAway]` finding (never baselined), including the indented lines that follow and continue
 * each matching diagnostic up to the next unindented line.
 */
export function uncoveredCompilerLines(
  fs: FileSystem,
  root: string,
  output: string,
  uncovered: readonly UncoveredViolation[],
): string[] {
  const wanted = new Map<string, Set<string>>();
  for (const { file, rule } of uncovered) {
    if (!rule.startsWith(ERRORPRONE_PREFIX)) continue;
    let checks = wanted.get(file);
    if (checks === undefined) {
      checks = new Set();
      wanted.set(file, checks);
    }
    checks.add(rule.slice(ERRORPRONE_PREFIX.length));
  }
  const kept: string[] = [];
  let keeping = false;
  for (const line of output.split(/\r?\n/)) {
    const matched = matchCompilerDiagnostic(line);
    if (matched !== undefined) {
      const file = toProjectRelativePath(fs, root, matched.file);
      keeping = matched.check === NULLAWAY_CHECK || (wanted.get(file)?.has(matched.check) ?? false);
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

/**
 * Counts Error Prone diagnostics per project-relative file and `errorprone:<CheckName>`, while
 * keeping `[NullAway]` findings separate so they are never baselined (ADR 0014).
 */
export function countErrorProneDiagnostics(
  fs: FileSystem,
  root: string,
  output: string,
): {
  readonly errorProne: JavaLintCounts;
  readonly nullAway: readonly CompilerDiagnostic[];
} {
  const errorProne: JavaLintCounts = {};
  const nullAway: CompilerDiagnostic[] = [];
  for (const diag of parseCompilerDiagnostics(output)) {
    const file = toProjectRelativePath(fs, root, diag.file);
    if (diag.check === NULLAWAY_CHECK) {
      nullAway.push({ ...diag, file });
      continue;
    }
    const rule = `${ERRORPRONE_PREFIX}${diag.check}`;
    const perFile = (errorProne[file] ??= {});
    perFile[rule] = (perFile[rule] ?? 0) + 1;
  }
  return { errorProne, nullAway };
}

function unescapeXml(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_match, entity: string) => {
    if (entity === "amp") return "&";
    if (entity === "lt") return "<";
    if (entity === "gt") return ">";
    if (entity === "quot") return '"';
    if (entity === "apos") return "'";
    if (entity.startsWith("#x")) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    if (entity.startsWith("#")) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    return `&${entity};`;
  });
}

function parseXmlAttributes(text: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrPattern = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const match of text.matchAll(attrPattern)) {
    const name = match[1];
    const value = match[2] ?? match[3] ?? "";
    if (name !== undefined) attrs[name] = unescapeXml(value);
  }
  return attrs;
}

/** Converts a Checkstyle `source` class name into `checkstyle:<RuleName>`. */
export function checkstyleRuleName(source: string): string {
  const short = source.slice(source.lastIndexOf(".") + 1);
  const trimmed =
    short.endsWith("Check") && short.length > "Check".length
      ? short.slice(0, -"Check".length)
      : short;
  return `${CHECKSTYLE_PREFIX}${trimmed}`;
}

const CHECKSTYLE_CONSOLE_LINE =
  /^(?:\[(?:ERROR|WARN|WARNING)\]\s+)?(.+?):\d+(?::\d+)?:\s+.*\[([A-Za-z0-9_.$]+)\]\s*$/;

/**
 * The lines of Maven Checkstyle console output for every uncovered file and `checkstyle:<Rule>`
 * entry, matched by project-relative path and by the rule name in brackets.
 */
export function uncoveredCheckstyleLines(
  fs: FileSystem,
  root: string,
  output: string,
  uncovered: readonly UncoveredViolation[],
): string[] {
  const wanted = new Map<string, Set<string>>();
  for (const { file, rule } of uncovered) {
    if (!rule.startsWith(CHECKSTYLE_PREFIX)) continue;
    let rules = wanted.get(file);
    if (rules === undefined) {
      rules = new Set();
      wanted.set(file, rules);
    }
    rules.add(rule);
  }
  const kept: string[] = [];
  for (const line of output.split(/\r?\n/)) {
    const match = CHECKSTYLE_CONSOLE_LINE.exec(line);
    if (match === null) continue;
    const [, rawFile = "", rawRule = ""] = match;
    const file = toProjectRelativePath(fs, root, rawFile);
    const rule = checkstyleRuleName(rawRule);
    if (wanted.get(file)?.has(rule) === true) kept.push(line);
  }
  return kept;
}

/** Parses Checkstyle's XML report (`target/checkstyle-result.xml`) into per-file rule counts. */
export function parseCheckstyleXml(fs: FileSystem, root: string, xml: string): JavaLintCounts {
  const counts: JavaLintCounts = {};
  const tagPattern =
    /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  let currentFile: string | undefined;
  for (const match of xml.matchAll(tagPattern)) {
    const [, closing = "", name = "", rawAttrs = "", selfClosing = ""] = match;
    if (name === "file") {
      if (closing === "/") {
        currentFile = undefined;
      } else if (selfClosing === "") {
        const attrs = parseXmlAttributes(rawAttrs);
        currentFile =
          attrs.name === undefined ? undefined : toProjectRelativePath(fs, root, attrs.name);
      }
      continue;
    }
    if (name === "error" && closing === "" && currentFile !== undefined) {
      const attrs = parseXmlAttributes(rawAttrs);
      if (attrs.severity === "ignore" || attrs.source === undefined || attrs.source === "") {
        continue;
      }
      const rule = checkstyleRuleName(attrs.source);
      const perFile = (counts[currentFile] ??= {});
      perFile[rule] = (perFile[rule] ?? 0) + 1;
    }
  }
  return counts;
}

export type CheckstyleRead =
  | { readonly status: "ok"; readonly counts: JavaLintCounts }
  | { readonly status: "error"; readonly message: string };

/** Reads Checkstyle rule counts after a `checkstyle:check` run. */
export function readCheckstyleCounts(ports: Ports, root: string, run: RunResult): CheckstyleRead {
  if (run.exitCode === null || (run.exitCode !== 0 && run.exitCode !== 1)) {
    const detail = failureDetail("mvn", run);
    return {
      status: "error",
      message: `checkstyle:check failed (exit code ${String(run.exitCode)})${detail === "" ? "" : `:\n${detail}`}`,
    };
  }
  const reportPath = join(root, CHECKSTYLE_REPORT);
  if (ports.fs.exists(reportPath)) {
    let xml: string;
    try {
      xml = ports.fs.readText(reportPath);
    } catch (error) {
      return {
        status: "error",
        message: `cannot read ${CHECKSTYLE_REPORT}: ${String(error)}`,
      };
    }
    const counts = parseCheckstyleXml(ports.fs, root, xml);
    if (run.exitCode !== 0 && Object.keys(counts).length === 0) {
      const detail = failureDetail("mvn", run);
      return {
        status: "error",
        message: `checkstyle:check exited non-zero with no violations in target/checkstyle-result.xml${detail === "" ? "" : `:\n${detail}`}`,
      };
    }
    return { status: "ok", counts };
  }
  if (run.exitCode === 0) return { status: "ok", counts: {} };
  const detail = failureDetail("mvn", run);
  return {
    status: "error",
    message: `checkstyle:check failed without writing target/checkstyle-result.xml${detail === "" ? "" : `:\n${detail}`}`,
  };
}

/** Merges multiple `JavaLintCounts` maps by summing counts per file and rule. */
export function mergeLintCounts(...parts: readonly JavaLintCounts[]): JavaLintCounts {
  const merged: JavaLintCounts = {};
  for (const part of parts) {
    for (const [file, rules] of Object.entries(part)) {
      const perFile = (merged[file] ??= {});
      for (const [rule, count] of Object.entries(rules)) {
        if (count > 0) perFile[rule] = (perFile[rule] ?? 0) + count;
      }
    }
  }
  return merged;
}

function readJsonFile(ports: Ports, root: string, relPath: string): unknown {
  const path = join(root, relPath);
  if (!ports.fs.exists(path)) return undefined;
  try {
    return JSON.parse(ports.fs.readText(path));
  } catch {
    throw new JavaToolFailure(`${relPath} is not valid JSON`);
  }
}

export function readJavaFormatBaseline(ports: Ports, root: string): string[] {
  const parsed = readJsonFile(ports, root, JAVA_FORMAT_BASELINE);
  if (parsed === undefined) return [];
  if (
    !isRecord(parsed) ||
    !Array.isArray(parsed.files) ||
    !parsed.files.every((item) => typeof item === "string")
  ) {
    throw new JavaToolFailure(`${JAVA_FORMAT_BASELINE} must contain a \`files\` list of strings`);
  }
  return [...new Set(parsed.files.map((file) => file.replaceAll("\\", "/")))].sort(compare);
}

export function writeJavaFormatBaseline(
  ports: Ports,
  root: string,
  files: readonly string[],
): boolean {
  const path = join(root, JAVA_FORMAT_BASELINE);
  const sorted = [...new Set(files.map((file) => file.replaceAll("\\", "/")))].sort(compare);
  if (sorted.length === 0) {
    ports.fs.remove(path);
    return false;
  }
  ports.fs.writeText(path, `${JSON.stringify({ files: sorted }, null, 2)}\n`);
  return true;
}

export function readJavaLintBaseline(ports: Ports, root: string): JavaLintCounts {
  const parsed = readJsonFile(ports, root, JAVA_LINT_BASELINE);
  if (parsed === undefined) return {};
  if (!isRecord(parsed) || !isRecord(parsed.files)) {
    throw new JavaToolFailure(`${JAVA_LINT_BASELINE} must contain a \`files\` map of rule counts`);
  }
  const result: JavaLintCounts = {};
  for (const [file, rules] of Object.entries(parsed.files)) {
    if (!isRecord(rules)) {
      throw new JavaToolFailure(`${JAVA_LINT_BASELINE}: entry for "${file}" must be an object`);
    }
    const perFile: Record<string, number> = {};
    for (const [rule, count] of Object.entries(rules)) {
      if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
        throw new JavaToolFailure(
          `${JAVA_LINT_BASELINE}: count for "${file}" "${rule}" must be a non-negative integer`,
        );
      }
      if (count > 0) perFile[rule] = count;
    }
    if (Object.keys(perFile).length > 0) result[file] = perFile;
  }
  return result;
}

export function writeJavaLintBaseline(ports: Ports, root: string, counts: JavaLintCounts): boolean {
  const path = join(root, JAVA_LINT_BASELINE);
  const files = sortedObject(
    Object.entries(counts)
      .map(
        ([file, rules]) =>
          [file, sortedObject(Object.entries(rules).filter(([, count]) => count > 0))] as [
            string,
            Record<string, number>,
          ],
      )
      .filter(([, rules]) => Object.keys(rules).length > 0),
  );
  if (Object.keys(files).length === 0) {
    ports.fs.remove(path);
    return false;
  }
  ports.fs.writeText(path, `${JSON.stringify({ files }, null, 2)}\n`);
  return true;
}

/** The parent poms `root`'s `pom.xml` reads from disk, nearest first. */
function localParentPoms(fs: FileSystem, root: string): string[] {
  const found: string[] = [];
  let pom = join(root, "pom.xml");
  while (fs.exists(pom)) {
    let path: string | undefined;
    try {
      path = parentRelativePath(fs.readText(pom));
    } catch (error) {
      // A pom this kit cannot read is Maven's to report.
      if (error instanceof Refusal) return found;
      throw error;
    }
    if (path === undefined) return found;
    const named = join(dirname(pom), path);
    const parent = fs.isDirectory(named) ? join(named, "pom.xml") : named;
    if (!fs.exists(parent) || found.includes(parent)) return found;
    found.push(parent);
    pom = parent;
  }
  return found;
}

const MAVEN_SETTINGS = ["maven.config", "jvm.config", "extensions.xml"] as const;

/** The settings files of the nearest `.mvn` folder above `root`, where Maven looks for one. */
function mavenSettingsAbove(fs: FileSystem, root: string): string[] {
  let folder = root;
  while (!fs.isDirectory(join(folder, ".mvn"))) {
    if (dirname(folder) === folder) return [];
    folder = dirname(folder);
  }
  if (folder === root) return [];
  return MAVEN_SETTINGS.map((name) => join(folder, ".mvn", name)).filter((path) => fs.exists(path));
}

function isInside(folder: string, path: string): boolean {
  const rel = relative(folder, path);
  return !rel.startsWith("..") && !isAbsolute(rel);
}

/**
 * Copies the project into a temporary folder, together with the files above it that Maven reads
 * (parent poms and `.mvn` settings), each at the same place relative to the project.
 */
function copyProject(
  fs: FileSystem,
  root: string,
): { readonly tempDir: string; readonly project: string } {
  const above = [...localParentPoms(fs, root), ...mavenSettingsAbove(fs, root)].filter(
    (path) => !isInside(root, path),
  );
  let base = root;
  while (!above.every((path) => isInside(base, path))) base = dirname(base);
  const tempDir = fs.copyToTempDir(root, COPY_EXCLUDES, relative(base, root));
  try {
    for (const path of above) fs.writeText(join(tempDir, relative(base, path)), fs.readText(path));
  } catch (error) {
    fs.removeDirectory(tempDir);
    throw error;
  }
  return { tempDir, project: join(tempDir, relative(base, root)) };
}

/**
 * Finds every file Spotless would reformat by copying the project without `target/`, committing
 * the copy in a throwaway git repository, running `spotless:apply` there, reading the changed
 * files from git, and deleting the copy (ADR 0014).
 */
export function runSpotlessInCopy(ports: Ports, root: string): StepRun {
  const { tempDir, project: copyDir } = copyProject(ports.fs, root);
  try {
    if (!ports.git.initSnapshot(copyDir)) {
      return {
        exitCode: 1,
        stdout: "",
        stderr: "failed to initialize throwaway git repository for Spotless",
      };
    }
    const mvn = mavenCommand(ports, root);
    const run = ports.runner.run(mvn, [...MAVEN_PREFIX, "spotless:apply"], copyDir);
    if (run.exitCode !== 0) return run;
    const changed = ports.git.modifiedFiles(copyDir);
    if (changed === undefined) {
      return {
        exitCode: 1,
        stdout: run.stdout,
        stderr: "failed to read changed files from throwaway git repository after spotless:apply",
      };
    }
    const files = [...new Set(changed.map((file) => file.replaceAll("\\", "/")))].sort(compare);
    return { ...run, files };
  } finally {
    ports.fs.removeDirectory(tempDir);
  }
}

/** Files in `now` that are not listed in `baseline`, sorted. */
export function uncoveredFormat(baseline: readonly string[], now: readonly string[]): string[] {
  const covered = new Set(baseline);
  return [...new Set(now)].filter((file) => !covered.has(file)).sort(compare);
}

/** Files in `baseline` that are no longer unformatted in `now`, sorted. */
export function staleFormatEntries(
  baseline: readonly string[],
  now: readonly string[],
): StaleEntry[] {
  const current = new Set(now);
  return [...baseline]
    .sort(compare)
    .filter((file) => !current.has(file))
    .map((file) => ({ kind: "format" as const, file }));
}

/** Violations in `now` whose count exceeds `baseline`, sorted by file then rule. */
export function uncoveredLint(baseline: JavaLintCounts, now: JavaLintCounts): UncoveredViolation[] {
  const found: UncoveredViolation[] = [];
  for (const file of Object.keys(now).sort(compare)) {
    const rules = now[file] ?? {};
    for (const rule of Object.keys(rules).sort(compare)) {
      const extra = (rules[rule] ?? 0) - (baseline[file]?.[rule] ?? 0);
      if (extra > 0) found.push({ file, rule, extra });
    }
  }
  return found;
}

/** Entries of `baseline` whose count exceeds `now`, sorted by file then rule. */
export function staleLintEntries(baseline: JavaLintCounts, now: JavaLintCounts): StaleEntry[] {
  const stale: StaleEntry[] = [];
  for (const file of Object.keys(baseline).sort(compare)) {
    const rules = baseline[file] ?? {};
    for (const rule of Object.keys(rules).sort(compare)) {
      if ((rules[rule] ?? 0) > (now[file]?.[rule] ?? 0)) {
        stale.push({ kind: "lint", file, rule });
      }
    }
  }
  return stale;
}

function hasRuleMatching(counts: JavaLintCounts, predicate: (rule: string) => boolean): boolean {
  return Object.values(counts).some((rules) => Object.keys(rules).some(predicate));
}

function totalLint(counts: JavaLintCounts): number {
  return Object.values(counts)
    .flatMap((rules) => Object.values(rules))
    .reduce((sum, count) => sum + count, 0);
}

/** Measures current Spotless, Error Prone and Checkstyle violations, with NullAway's apart. */
function measureJavaViolations(
  ports: Ports,
  root: string,
): {
  readonly formatFiles: readonly string[];
  readonly lint: JavaLintCounts;
  readonly nullAway: readonly CompilerDiagnostic[];
} {
  const mvn = mavenCommand(ports, root);
  const formatRun = runSpotlessInCopy(ports, root);
  if (formatRun.exitCode !== 0 || formatRun.files === undefined) {
    const detail = failureDetail(mvn, formatRun);
    throw new JavaToolFailure(
      `\`${mvn} ${[...MAVEN_PREFIX, "spotless:apply"].join(" ")}\` failed${detail === "" ? "" : `:\n${detail}`}`,
    );
  }

  const compileRun = ports.runner.run(mvn, [...MAVEN_PREFIX, "clean", "test-compile"], root);
  if (compileRun.exitCode !== 0) {
    const detail = failureDetail(mvn, compileRun);
    throw new JavaToolFailure(
      `\`${mvn} ${[...MAVEN_PREFIX, "clean", "test-compile"].join(" ")}\` failed${detail === "" ? "" : `:\n${detail}`}`,
    );
  }
  const { errorProne, nullAway } = countErrorProneDiagnostics(
    ports.fs,
    root,
    `${compileRun.stdout}\n${compileRun.stderr}`,
  );

  ports.fs.remove(join(root, CHECKSTYLE_REPORT));
  const checkstyleRun = ports.runner.run(mvn, [...MAVEN_PREFIX, "checkstyle:check"], root);
  const checkstyle = readCheckstyleCounts(ports, root, checkstyleRun);
  if (checkstyle.status === "error") throw new JavaToolFailure(checkstyle.message);

  return {
    formatFiles: formatRun.files,
    lint: mergeLintCounts(errorProne, checkstyle.counts),
    nullAway,
  };
}

/** Records `.numenor-baseline/format.json` and `.numenor-baseline/lint.json` at adoption (ADR 0014). */
export function recordJavaBaselines(
  ports: Ports,
  root: string,
  settings: JavaSettings,
): JavaBaselineCounts {
  try {
    const { formatFiles, lint } = measureJavaViolations(ports, root);
    const filesWritten: string[] = [];
    if (writeJavaFormatBaseline(ports, root, formatFiles)) {
      filesWritten.push(JAVA_FORMAT_BASELINE);
    }
    if (writeJavaLintBaseline(ports, root, lint)) {
      filesWritten.push(JAVA_LINT_BASELINE);
    }
    return {
      format: formatFiles.length,
      lint: totalLint(lint),
      filesWritten,
    };
  } finally {
    cleanupCompiledArchitectureTest(ports.fs, root, settings);
  }
}

/**
 * Adds what the installed tools find now to Java's format and lint baselines and lists what was
 * added, one line per entry. Existing entries stay (only `shrinkJavaBaselines` removes them), and
 * `[NullAway]` findings never enter the lint baseline (ADR 0014): they are returned apart, because
 * the check fails on them.
 */
export function addNewJavaViolations(
  ports: Ports,
  root: string,
  settings: JavaSettings,
): { readonly added: readonly string[]; readonly nullAway: readonly CompilerDiagnostic[] } {
  const formatBefore = readJavaFormatBaseline(ports, root);
  const lintBefore = readJavaLintBaseline(ports, root);
  try {
    const { formatFiles, lint: nowLint, nullAway } = measureJavaViolations(ports, root);
    const added: string[] = [];

    const newLint = uncoveredLint(lintBefore, nowLint);
    if (newLint.length > 0) {
      const mergedLint: JavaLintCounts = Object.fromEntries(
        Object.entries(lintBefore).map(([file, rules]) => [file, { ...rules }]),
      );
      for (const { file, rule, extra } of newLint) {
        const perFile = (mergedLint[file] ??= {});
        perFile[rule] = (perFile[rule] ?? 0) + extra;
        added.push(`lint baseline: ${file} ${rule}${extra > 1 ? ` (${String(extra)} more)` : ""}`);
      }
      writeJavaLintBaseline(ports, root, mergedLint);
    }

    const newFormat = uncoveredFormat(formatBefore, formatFiles);
    if (newFormat.length > 0) {
      writeJavaFormatBaseline(ports, root, [...formatBefore, ...newFormat]);
      added.push(...newFormat.map((file) => `format baseline: ${file}`));
    }

    return { added, nullAway };
  } finally {
    cleanupCompiledArchitectureTest(ports.fs, root, settings);
  }
}

/** Stale entries of one baseline (`lint`, `format` or `types`), measured from the check's runs. */
export function findStaleJava(
  ports: Ports,
  root: string,
  kind: StaleBaselineKind,
  runs: ReadonlyMap<string, StepRun>,
): StaleReport {
  if (kind === "types") return { stale: [] };
  try {
    if (kind === "format") {
      const formatBaseline = readJavaFormatBaseline(ports, root);
      if (formatBaseline.length === 0) return { stale: [] };
      const formatRun = runs.get(JAVA_STEP_NAMES.format);
      if (formatRun?.exitCode !== 0 || formatRun.files === undefined) {
        return {
          stale: [],
          error: "spotless did not complete; format baseline could not be measured",
        };
      }
      return { stale: staleFormatEntries(formatBaseline, formatRun.files) };
    }

    const lintBaseline = readJavaLintBaseline(ports, root);
    const hasCheckstyle = hasRuleMatching(lintBaseline, (rule) =>
      rule.startsWith(CHECKSTYLE_PREFIX),
    );
    const hasErrorProne = hasRuleMatching(
      lintBaseline,
      (rule) => !rule.startsWith(CHECKSTYLE_PREFIX),
    );

    let epCounts: JavaLintCounts = {};
    if (hasErrorProne) {
      const compileRun = runs.get(JAVA_STEP_NAMES.compile);
      if (compileRun?.exitCode !== 0) {
        return {
          stale: [],
          error: "clean test-compile did not succeed; Error Prone baseline could not be measured",
        };
      }
      epCounts = countErrorProneDiagnostics(
        ports.fs,
        root,
        `${compileRun.stdout}\n${compileRun.stderr}`,
      ).errorProne;
    }

    let csCounts: JavaLintCounts = {};
    if (hasCheckstyle) {
      const csRun = runs.get(JAVA_STEP_NAMES.checkstyle);
      if (csRun === undefined) {
        return {
          stale: [],
          error: "checkstyle:check did not run; Checkstyle baseline could not be measured",
        };
      }
      const cs = readCheckstyleCounts(ports, root, csRun);
      if (cs.status === "error") return { stale: [], error: cs.message };
      csCounts = cs.counts;
    }

    if (hasCheckstyle || hasErrorProne) {
      return { stale: staleLintEntries(lintBaseline, mergeLintCounts(epCounts, csCounts)) };
    }
    return { stale: [] };
  } catch (error) {
    if (error instanceof JavaToolFailure) return { stale: [], error: error.message };
    throw error;
  }
}

/** Removes stale entries from Java's format, lint and legacy-module baselines. */
export function shrinkJavaBaselines(
  ports: Ports,
  root: string,
  _kitVersion: string,
  settings: JavaSettings,
): { readonly stale: readonly StaleEntry[]; readonly error?: string } {
  const mvn = mavenCommand(ports, root);
  try {
    const formatBaseline = readJavaFormatBaseline(ports, root);
    const lintBaseline = readJavaLintBaseline(ports, root);
    const removed: StaleEntry[] = [];

    const hasCheckstyle = hasRuleMatching(lintBaseline, (rule) =>
      rule.startsWith(CHECKSTYLE_PREFIX),
    );
    const hasErrorProne = hasRuleMatching(
      lintBaseline,
      (rule) => !rule.startsWith(CHECKSTYLE_PREFIX),
    );

    if (hasCheckstyle || hasErrorProne) {
      let epCounts: JavaLintCounts = {};
      if (hasErrorProne) {
        const compileRun = ports.runner.run(mvn, [...MAVEN_PREFIX, "clean", "test-compile"], root);
        if (compileRun.exitCode !== 0) {
          const detail = failureDetail(mvn, compileRun);
          throw new JavaToolFailure(
            `\`${mvn} ${[...MAVEN_PREFIX, "clean", "test-compile"].join(" ")}\` failed${detail === "" ? "" : `:\n${detail}`}`,
          );
        }
        epCounts = countErrorProneDiagnostics(
          ports.fs,
          root,
          `${compileRun.stdout}\n${compileRun.stderr}`,
        ).errorProne;
      }

      let csCounts: JavaLintCounts = {};
      if (hasCheckstyle) {
        ports.fs.remove(join(root, CHECKSTYLE_REPORT));
        const csRun = ports.runner.run(mvn, [...MAVEN_PREFIX, "checkstyle:check"], root);
        const cs = readCheckstyleCounts(ports, root, csRun);
        if (cs.status === "error") throw new JavaToolFailure(cs.message);
        csCounts = cs.counts;
      }

      const nowLint = mergeLintCounts(epCounts, csCounts);
      const lintStale = staleLintEntries(lintBaseline, nowLint);
      if (lintStale.length > 0) {
        const nextLint: JavaLintCounts = {};
        for (const [file, rules] of Object.entries(lintBaseline)) {
          const nextRules: Record<string, number> = {};
          for (const [rule, count] of Object.entries(rules)) {
            const kept = Math.min(count, nowLint[file]?.[rule] ?? 0);
            if (kept > 0) nextRules[rule] = kept;
          }
          if (Object.keys(nextRules).length > 0) nextLint[file] = nextRules;
        }
        writeJavaLintBaseline(ports, root, nextLint);
        removed.push(...lintStale);
      }
    }

    if (formatBaseline.length > 0) {
      const formatRun = runSpotlessInCopy(ports, root);
      if (formatRun.exitCode !== 0 || formatRun.files === undefined) {
        const detail = failureDetail(mvn, formatRun);
        throw new JavaToolFailure(
          `\`${mvn} ${[...MAVEN_PREFIX, "spotless:apply"].join(" ")}\` failed${detail === "" ? "" : `:\n${detail}`}`,
        );
      }
      const formatStale = staleFormatEntries(formatBaseline, formatRun.files);
      if (formatStale.length > 0) {
        const gone = new Set(formatStale.map((entry) => entry.file));
        const kept = formatBaseline.filter((file) => !gone.has(file));
        writeJavaFormatBaseline(ports, root, kept);
        removed.push(...formatStale);
      }
    }

    const missingLegacy = checkJavaPlacement(ports.fs, root, settings).stale;
    if (missingLegacy.length > 0) {
      const gone = new Set(missingLegacy);
      const nextSettings: JavaSettings = {
        ...settings,
        legacyModules: settings.legacyModules.filter((file) => !gone.has(file)),
      };
      ports.fs.writeText(join(root, "numenor.json"), serializeSettings(nextSettings));
      removed.push(...missingLegacy.map((file) => ({ kind: "architecture" as const, file })));
    }

    return { stale: removed };
  } catch (error) {
    if (error instanceof JavaToolFailure) return { stale: [], error: error.message };
    throw error;
  } finally {
    cleanupCompiledArchitectureTest(ports.fs, root, settings);
  }
}
