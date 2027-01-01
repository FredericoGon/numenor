import { join } from "node:path";
import { failureSummaryLine } from "../../failure-detail.ts";
import type { FileSystem, Ports } from "../../ports.ts";
import type { ExtraCheck, Step, StepJudgement, StepRun } from "../language.ts";
import {
  CHECKSTYLE_PREFIX,
  CHECKSTYLE_REPORT,
  cleanupCompiledArchitectureTest,
  compiledArchitectureTestPath,
  countErrorProneDiagnostics,
  ERRORPRONE_PREFIX,
  JAVA_STEP_NAMES,
  JavaToolFailure,
  MAVEN_PREFIX,
  mavenCommand,
  parseCompilerDiagnostics,
  readCheckstyleCounts,
  readJavaFormatBaseline,
  readJavaLintBaseline,
  runSpotlessInCopy,
  uncoveredCheckstyleLines,
  uncoveredCompilerLines,
  uncoveredFormat,
  uncoveredLint,
  type CompilerDiagnostic,
  type UncoveredViolation,
} from "./baselines.ts";
import { javaKit } from "./kit.ts";
import { JAVA_LAYERS } from "./placement.ts";
import { pomProfileMatches, renderPomProfile } from "./pom-text.ts";
import { javaPackagePath, type JavaSettings } from "./settings.ts";

export {
  cleanupCompiledArchitectureTest,
  compiledArchitectureTestPath,
  JAVA_STEP_NAMES,
  mavenCommand,
  parseCompilerDiagnostics,
  type CompilerDiagnostic,
};

/** The Maven tool steps of the Java check, in the order they run. */
export function javaSteps(ports: Ports, root: string): readonly Step[] {
  const mvn = mavenCommand(ports, root);
  return [
    { name: JAVA_STEP_NAMES.format, tool: mvn, args: [...MAVEN_PREFIX, "spotless:apply"] },
    { name: JAVA_STEP_NAMES.compile, tool: mvn, args: [...MAVEN_PREFIX, "clean", "test-compile"] },
    { name: JAVA_STEP_NAMES.checkstyle, tool: mvn, args: [...MAVEN_PREFIX, "checkstyle:check"] },
    {
      name: JAVA_STEP_NAMES.architecture,
      tool: mvn,
      args: [...MAVEN_PREFIX, "test", "-Dgroups=numenor-architecture"],
    },
    {
      name: JAVA_STEP_NAMES.tests,
      tool: mvn,
      args: [...MAVEN_PREFIX, "test", "-DexcludedGroups=numenor-architecture"],
    },
  ];
}

/**
 * Runs one Java check step. Format runs `spotless:apply` in a throwaway copy so the project's
 * files are never rewritten (ADR 0014); Checkstyle clears any stale XML report before running.
 */
export function runJavaStep(ports: Ports, root: string, step: Step): StepRun {
  if (step.name === JAVA_STEP_NAMES.format) return runSpotlessInCopy(ports, root);
  if (step.name === JAVA_STEP_NAMES.checkstyle) ports.fs.remove(join(root, CHECKSTYLE_REPORT));
  return ports.runner.run(step.tool, step.args, root);
}

const ARCH_FAILURE =
  /^\[ERROR\]\s+(?:[A-Za-z0-9_.]+\.)?NumenorArchitectureTest\.([A-Za-z0-9_]+)(?::\d+\s|\s+.*<<<\s*(?:FAILURE|ERROR)!)/;

/** Failed rule method names from Surefire output for `NumenorArchitectureTest`. */
export function parseArchUnitFailures(output: string): string[] {
  const seen = new Set<string>();
  for (const line of output.split(/\r?\n/)) {
    const match = ARCH_FAILURE.exec(line);
    if (match?.[1] !== undefined) seen.add(match[1]);
  }
  return [...seen];
}

const ARCH_RESULT =
  /Tests run: (\d+), Failures: (\d+), Errors: (\d+), Skipped: (\d+),.* in (?:[A-Za-z0-9_$]+\.)*NumenorArchitectureTest\s*$/;

/**
 * Whether Surefire reports that the layer rules ran. Maven's exit code does not tell: it is also 0
 * when the project's pom skips tests or filters the kit's test out.
 */
function architectureRulesRan(output: string): boolean {
  return output.split(/\r?\n/).some((line) => {
    const match = ARCH_RESULT.exec(line);
    return match !== null && Number(match[1]) > 0 && Number(match[4]) === 0;
  });
}

function judgeArchitecture(item: Step, output: string): StepJudgement {
  // `maven.test.failure.ignore` makes Maven exit 0 although rules are broken.
  if (parseArchUnitFailures(output).length > 0) return { ok: false };
  if (architectureRulesRan(output)) return { ok: true };
  return {
    ok: false,
    lines: [
      `${item.name}: Maven finished without running all the layer rules (NumenorArchitectureTest).`,
      "A setting in pom.xml or .mvn/ skips or filters tests: look for skipTests, maven.test.skip,",
      "or Surefire's groups, excludedGroups, includes and excludes.",
    ],
  };
}

function judgeFormat(ports: Ports, root: string, item: Step, run: StepRun): StepJudgement {
  if (run.exitCode !== 0 || run.files === undefined) return { ok: false };
  const baseline = readJavaFormatBaseline(ports, root);
  const uncovered = uncoveredFormat(baseline, run.files);
  if (uncovered.length === 0) {
    return run.files.length > 0
      ? {
          ok: true,
          lines: [`${item.name}: passed (every unformatted file is in the format baseline)`],
        }
      : { ok: true };
  }
  return {
    ok: false,
    lines: [
      `${item.name}: unformatted files not in the format baseline:`,
      ...uncovered.map((file) => `  ${file}`),
      `Run \`${item.tool} -Pnumenor spotless:apply\` to format them.`,
    ],
    printedOutput: [],
  };
}

function judgeCompile(ports: Ports, root: string, item: Step, run: StepRun): StepJudgement {
  if (run.exitCode !== 0) return { ok: false };
  const output = `${run.stdout}\n${run.stderr}`;
  const { errorProne, nullAway } = countErrorProneDiagnostics(ports.fs, root, output);
  const baseline = readJavaLintBaseline(ports, root);
  const uncovered = uncoveredLint(baseline, errorProne);
  if (nullAway.length === 0 && uncovered.length === 0) {
    return Object.keys(errorProne).length > 0
      ? {
          ok: true,
          lines: [`${item.name}: passed (every Error Prone diagnostic is in the lint baseline)`],
        }
      : { ok: true };
  }
  const lines: string[] = [];
  if (nullAway.length > 0) {
    lines.push(
      `${item.name}: ${String(nullAway.length)} [NullAway] diagnostic${nullAway.length === 1 ? "" : "s"} found (never baselined):`,
    );
  }
  if (uncovered.length > 0) {
    lines.push(`${item.name}: Error Prone diagnostics not covered by the lint baseline:`);
  }
  return {
    ok: false,
    lines,
    printedOutput: uncoveredCompilerLines(ports.fs, root, output, uncovered),
  };
}

function judgeCheckstyle(ports: Ports, root: string, item: Step, run: StepRun): StepJudgement {
  const report = readCheckstyleCounts(ports, root, run);
  if (report.status === "error") return { ok: false };
  const baseline = readJavaLintBaseline(ports, root);
  const uncovered = uncoveredLint(baseline, report.counts);
  if (uncovered.length === 0) {
    return Object.keys(report.counts).length > 0
      ? { ok: true, lines: [`${item.name}: passed (every violation is in the lint baseline)`] }
      : { ok: true };
  }
  const matched = uncoveredCheckstyleLines(
    ports.fs,
    root,
    `${run.stdout}\n${run.stderr}`,
    uncovered,
  );
  if (matched.length === 0) {
    return {
      ok: false,
      lines: [
        `${item.name}: violations not covered by the lint baseline:`,
        ...uncovered.map(
          (v) => `  ${v.file} ${v.rule} (${String(v.extra)} more than the baseline records)`,
        ),
      ],
      printedOutput: [],
    };
  }
  return {
    ok: false,
    lines: [`${item.name}: violations not covered by the lint baseline:`],
    printedOutput: matched,
  };
}

export function judgeJavaStep(ports: Ports, root: string, item: Step, run: StepRun): StepJudgement {
  try {
    if (item.name === JAVA_STEP_NAMES.format) return judgeFormat(ports, root, item, run);
    if (item.name === JAVA_STEP_NAMES.compile) return judgeCompile(ports, root, item, run);
    if (item.name === JAVA_STEP_NAMES.checkstyle) return judgeCheckstyle(ports, root, item, run);
    if (run.exitCode !== 0) return { ok: false };
    if (item.name === JAVA_STEP_NAMES.architecture) {
      return judgeArchitecture(item, `${run.stdout}\n${run.stderr}`);
    }
    return { ok: true };
  } catch (error) {
    if (error instanceof JavaToolFailure) {
      return { ok: false, lines: [`${item.name}: ${error.message}`] };
    }
    throw error;
  }
}

/** The checks behind the compile step's failure, with how many findings the baseline leaves over. */
function compileNote(ports: Ports, root: string, run: StepRun): string | undefined {
  const { errorProne, nullAway } = countErrorProneDiagnostics(
    ports.fs,
    root,
    `${run.stdout}\n${run.stderr}`,
  );
  let uncovered: readonly UncoveredViolation[];
  try {
    uncovered = uncoveredLint(readJavaLintBaseline(ports, root), errorProne);
  } catch (error) {
    if (error instanceof JavaToolFailure) return error.message;
    throw error;
  }
  const count = uncovered.reduce((sum, { extra }) => sum + extra, nullAway.length);
  if (count === 0) return undefined;
  const checks = new Set([
    ...uncovered.map(({ rule }) => rule.slice(ERRORPRONE_PREFIX.length)),
    ...nullAway.map(({ check }) => check),
  ]);
  return `${String(count)} diagnostic${count === 1 ? "" : "s"} (${[...checks].join(", ")})`;
}

function checkstyleNote(ports: Ports, root: string, run: StepRun): string | undefined {
  const report = readCheckstyleCounts(ports, root, run);
  if (report.status === "error") return undefined;
  let uncovered: readonly UncoveredViolation[];
  try {
    uncovered = uncoveredLint(readJavaLintBaseline(ports, root), report.counts);
  } catch (error) {
    if (error instanceof JavaToolFailure) return undefined;
    throw error;
  }
  const count = uncovered.reduce((sum, { extra }) => sum + extra, 0);
  if (count === 0) return undefined;
  const rules = new Set(uncovered.map(({ rule }) => rule.slice(CHECKSTYLE_PREFIX.length)));
  return `${String(count)} violation${count === 1 ? "" : "s"} (${[...rules].join(", ")})`;
}

export function javaFailureNote(
  item: Step,
  run: StepRun,
  ports: Ports,
  root: string,
): string | undefined {
  if (item.name === JAVA_STEP_NAMES.format && run.exitCode === 0 && run.files !== undefined) {
    return "unformatted files not in format baseline";
  }
  if (item.name === JAVA_STEP_NAMES.compile) {
    const note = compileNote(ports, root, run);
    if (note !== undefined) return note;
  }
  if (item.name === JAVA_STEP_NAMES.checkstyle) {
    const note = checkstyleNote(ports, root, run);
    if (note !== undefined) return note;
  }
  if (item.name === JAVA_STEP_NAMES.architecture) {
    const broken = parseArchUnitFailures(`${run.stdout}\n${run.stderr}`);
    if (broken.length > 0) return `broken — ${broken.join("; ")}`;
    if (run.exitCode === 0) return "the layer rules did not run";
  }
  return run.exitCode === 0 ? undefined : failureSummaryLine(item.tool, run);
}

/** Checks that `pom.xml`'s marked `numenor` profile matches what the installed kit generates. */
export function pomIntegrityProblems(ports: Ports, root: string): readonly string[] {
  const pomPath = join(root, "pom.xml");
  if (!ports.fs.exists(pomPath)) return ["pom.xml (numenor profile)"];
  const pomXml = ports.fs.readText(pomPath);
  const expected = renderPomProfile(javaKit(ports));
  return pomProfileMatches(pomXml, expected) ? [] : ["pom.xml (numenor profile)"];
}

function stripJavaCommentsAndLiterals(source: string): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    if (source.startsWith("//", i)) {
      const nl = source.indexOf("\n", i + 2);
      if (nl < 0) break;
      out += "\n";
      i = nl + 1;
      continue;
    }
    if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      if (end < 0) break;
      out += " ";
      i = end + 2;
      continue;
    }
    if (source.startsWith('"""', i)) {
      out += " ";
      i += 3;
      while (i < source.length) {
        if (source[i] === "\\" && i + 1 < source.length) {
          i += 2;
          continue;
        }
        if (source.startsWith('"""', i)) {
          i += 3;
          break;
        }
        i++;
      }
      continue;
    }
    if (source[i] === '"' || source[i] === "'") {
      const quote = source[i] ?? '"';
      out += " ";
      i++;
      while (i < source.length) {
        const ch = source[i] ?? "";
        i++;
        if (ch === "\\" && i < source.length) {
          i++;
          continue;
        }
        if (ch === quote) break;
      }
      continue;
    }
    out += source[i] ?? "";
    i++;
  }
  return out;
}

/** Whether a `package-info.java` file marks its package with JSpecify's `@NullMarked`. */
export function hasNullMarkedAnnotation(source: string): boolean {
  const stripped = stripJavaCommentsAndLiterals(source);
  const pkgMatch = /\bpackage\s+[A-Za-z_][A-Za-z0-9_.]*\s*;/.exec(stripped);
  if (pkgMatch === null) return false;
  const beforePackage = stripped.slice(0, pkgMatch.index);
  const afterPackage = stripped.slice(pkgMatch.index + pkgMatch[0].length);
  if (/@\s*(?:org\s*\.\s*jspecify\s*\.\s*annotations\s*\.\s*)?NullUnmarked\b/.test(beforePackage)) {
    return false;
  }
  if (/@\s*org\s*\.\s*jspecify\s*\.\s*annotations\s*\.\s*NullMarked\b/.test(beforePackage)) {
    return true;
  }
  if (!/@\s*NullMarked\b/.test(beforePackage)) return false;
  return /\bimport\s+org\s*\.\s*jspecify\s*\.\s*annotations\s*\.\s*(?:NullMarked|\*)\s*;/.test(
    afterPackage,
  );
}

/**
 * Layer packages (under `core/`, `adapters/`, `entrypoints/`) that hold `.java` files without a
 * `@NullMarked` `package-info.java`, sorted (ADR 0013).
 */
export function findUnmarkedLayerPackages(
  fs: FileSystem,
  root: string,
  basePackage: string,
): string[] {
  const baseDir = `src/main/java/${javaPackagePath(basePackage)}`;
  const unmarked: string[] = [];

  function walk(rel: string): void {
    const abs = join(root, rel);
    if (!fs.isDirectory(abs)) return;
    let hasJavaFile = false;
    let hasPackageInfo = false;
    for (const entry of fs.readDirectory(abs)) {
      const path = `${rel}/${entry}`;
      if (fs.isDirectory(join(root, path))) {
        if (!entry.startsWith(".")) walk(path);
      } else if (entry.endsWith(".java")) {
        hasJavaFile = true;
        if (entry === "package-info.java") hasPackageInfo = true;
      }
    }
    if (
      hasJavaFile &&
      (!hasPackageInfo ||
        !hasNullMarkedAnnotation(fs.readText(join(root, rel, "package-info.java"))))
    ) {
      unmarked.push(rel);
    }
  }

  for (const layer of JAVA_LAYERS) walk(`${baseDir}/${layer}`);
  return unmarked.sort();
}

export function checkNullMarkedPackages(
  ports: Ports,
  root: string,
  settings: JavaSettings,
): readonly ExtraCheck[] {
  return [
    {
      name: JAVA_STEP_NAMES.nullMarked,
      run() {
        const unmarked = findUnmarkedLayerPackages(ports.fs, root, settings.package);
        const layersDir = `src/main/java/${javaPackagePath(settings.package)}`;
        const lines =
          unmarked.length === 0
            ? []
            : [
                `${JAVA_STEP_NAMES.nullMarked}: FAILED. These packages under ${layersDir}/{core,adapters,entrypoints} have no @NullMarked package-info.java:`,
                ...unmarked.map((pkg) => `  ${pkg}`),
                "Add a package-info.java marked @NullMarked (org.jspecify.annotations.NullMarked) to each package.",
              ];
        return {
          ok: unmarked.length === 0,
          detail: unmarked.length === 0 ? "" : `${String(unmarked.length)} unmarked`,
          lines,
        };
      },
    },
  ];
}
