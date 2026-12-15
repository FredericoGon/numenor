import { join } from "node:path";
import type { FileSystem, Ports, RunResult } from "../../ports.ts";
import type { Step, StepResult } from "../language.ts";
import { javaKit } from "./kit.ts";
import { JAVA_LAYERS } from "./placement.ts";
import { pomProfileMatches, renderPomProfile } from "./pom-text.ts";
import { javaPackagePath, type JavaSettings } from "./settings.ts";

export const JAVA_STEP_NAMES = {
  format: "spotless:check",
  compile: "clean test-compile",
  checkstyle: "checkstyle:check",
  architecture: "archunit",
  tests: "mvn test",
  nullMarked: "layer packages are @NullMarked",
} as const;

const MAVEN_PREFIX = ["-B", "-ntp", "-Pnumenor"] as const;

/** The Maven executable to run in `root`: `./mvnw` when the project has one, else `mvn`. */
export function mavenCommand(ports: Ports, root: string): string {
  return ports.fs.exists(join(root, "mvnw")) ? "./mvnw" : "mvn";
}

/** The Maven tool steps of the Java check, in the order they run. */
export function javaSteps(ports: Ports, root: string): readonly Step[] {
  const mvn = mavenCommand(ports, root);
  return [
    { name: JAVA_STEP_NAMES.format, tool: mvn, args: [...MAVEN_PREFIX, "spotless:check"] },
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

export interface CompilerDiagnostic {
  readonly file: string;
  readonly line: number;
  readonly column?: number;
  readonly check: string;
  readonly message: string;
}

/**
 * Error Prone and NullAway print diagnostics as warnings with `[CheckName]` after `:[line,col]` or
 * `:[line]`. Check names start with an uppercase letter, which separates them from `javac` `-Xlint`
 * categories (`[deprecation]`, `[unchecked]`).
 */
const DIAGNOSTIC_LINE =
  /^(?:\[(?:WARNING|ERROR)\]\s+)?(.+?\.java):\[(\d+)(?:,(\d+))?\]\s+\[([A-Z][A-Za-z0-9_]*)\](?:\s+(.*))?$/;

/** Parses Error Prone and NullAway diagnostics from Maven compiler output. */
export function parseCompilerDiagnostics(output: string): CompilerDiagnostic[] {
  const found: CompilerDiagnostic[] = [];
  for (const line of output.split(/\r?\n/)) {
    const match = DIAGNOSTIC_LINE.exec(line);
    if (match === null) continue;
    const [, file = "", lineText = "", columnText, check = "", message = ""] = match;
    found.push({
      file,
      line: Number(lineText),
      ...(columnText === undefined ? {} : { column: Number(columnText) }),
      check,
      message,
    });
  }
  return found;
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

function judgeArchitecture(item: Step, output: string, out: string[]): boolean {
  // `maven.test.failure.ignore` makes Maven exit 0 although rules are broken.
  if (parseArchUnitFailures(output).length > 0) return false;
  if (architectureRulesRan(output)) return true;
  out.push(
    `${item.name}: Maven finished without running all the layer rules (NumenorArchitectureTest).`,
    "A setting in pom.xml or .mvn/ skips or filters tests: look for skipTests, maven.test.skip,",
    "or Surefire's groups, excludedGroups, includes and excludes.",
  );
  return false;
}

export function judgeJavaStep(
  _ports: Ports,
  _root: string,
  item: Step,
  run: RunResult,
  out: string[],
): boolean {
  if (run.exitCode !== 0) return false;
  const output = `${run.stdout}\n${run.stderr}`;
  if (item.name === JAVA_STEP_NAMES.architecture) return judgeArchitecture(item, output, out);
  if (item.name !== JAVA_STEP_NAMES.compile) return true;
  const diagnostics = parseCompilerDiagnostics(output);
  if (diagnostics.length === 0) return true;
  out.push(
    `${item.name}: ${String(diagnostics.length)} Error Prone / NullAway diagnostic${diagnostics.length === 1 ? "" : "s"} found:`,
    ...diagnostics.map((d) => {
      const pos = d.column === undefined ? String(d.line) : `${String(d.line)},${String(d.column)}`;
      const suffix = d.message === "" ? "" : ` ${d.message}`;
      return `  ${d.file}:[${pos}] [${d.check}]${suffix}`;
    }),
  );
  return false;
}

export function javaFailureNote(item: Step, run: RunResult): string | undefined {
  if (item.name === JAVA_STEP_NAMES.compile) {
    const diagnostics = parseCompilerDiagnostics(`${run.stdout}\n${run.stderr}`);
    if (diagnostics.length === 0) return undefined;
    const checks = [...new Set(diagnostics.map((d) => d.check))];
    return `${String(diagnostics.length)} diagnostic${diagnostics.length === 1 ? "" : "s"} (${checks.join(", ")})`;
  }
  if (item.name === JAVA_STEP_NAMES.architecture) {
    const broken = parseArchUnitFailures(`${run.stdout}\n${run.stderr}`);
    if (broken.length > 0) return `broken — ${broken.join("; ")}`;
    if (run.exitCode === 0) return "the layer rules did not run";
  }
  return undefined;
}

/** Checks that `pom.xml`'s marked `numenor` profile matches what the installed kit generates. */
export function pomIntegrityProblems(ports: Ports, root: string): readonly string[] {
  const pomPath = join(root, "pom.xml");
  if (!ports.fs.exists(pomPath)) return ["pom.xml (numenor profile)"];
  const pomXml = ports.fs.readText(pomPath);
  const expected = renderPomProfile(javaKit(ports));
  return pomProfileMatches(pomXml, expected) ? [] : ["pom.xml (numenor profile)"];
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
  out: string[],
): readonly StepResult[] {
  const unmarked = findUnmarkedLayerPackages(ports.fs, root, settings.package);
  const layersDir = `src/main/java/${javaPackagePath(settings.package)}`;
  if (unmarked.length > 0) {
    out.push(
      `${JAVA_STEP_NAMES.nullMarked}: FAILED. These packages under ${layersDir}/{core,adapters,entrypoints} have no @NullMarked package-info.java:`,
      ...unmarked.map((pkg) => `  ${pkg}`),
      "Add a package-info.java marked @NullMarked (org.jspecify.annotations.NullMarked) to each package.",
      "",
    );
  }
  return [
    {
      name: JAVA_STEP_NAMES.nullMarked,
      ok: unmarked.length === 0,
      detail: unmarked.length === 0 ? "" : `${String(unmarked.length)} unmarked`,
    },
  ];
}
