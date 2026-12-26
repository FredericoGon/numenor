import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { debtReport } from "../src/core/debt-report.ts";
import {
  CHECKSTYLE_REPORT,
  countErrorProneDiagnostics,
  findStaleJava,
  JAVA_FORMAT_BASELINE,
  JAVA_LINT_BASELINE,
  JAVA_STEP_NAMES,
  parseCheckstyleXml,
  recordJavaBaselines,
  shrinkJavaBaselines,
  uncoveredCheckstyleLines,
  uncoveredCompilerLines,
  type JavaLintCounts,
} from "../src/core/languages/java/baselines.ts";
import type { JavaSettings } from "../src/core/languages/java/settings.ts";
import type { StepRun } from "../src/core/languages/language.ts";
import { LANGUAGES } from "../src/core/languages/registry.ts";
import type { FileSystem, Git, Ports, ProcessRunner, RunResult } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";

const repoRoot = new URL("..", import.meta.url).pathname;
const CAPTURED = JSON.parse(
  readFileSync(join(repoRoot, "test/fixtures/java/captured/java-tools.json"), "utf8"),
) as {
  readonly spotless: { readonly pass: RunResult };
  readonly compile: { readonly pass: RunResult; readonly failWarningsMode: RunResult };
  readonly checkstyle: { readonly pass: RunResult; readonly fail: RunResult };
  readonly archunit: { readonly pass: RunResult };
  readonly tests: { readonly pass: RunResult };
  readonly dependencyTree: { readonly boot3: RunResult };
};
const CHECKSTYLE_CLEAN_XML = readFileSync(
  join(repoRoot, "test/fixtures/java/captured/checkstyle-result-clean.xml"),
  "utf8",
);
const CHECKSTYLE_VIOLATIONS_XML = readFileSync(
  join(repoRoot, "test/fixtures/java/captured/checkstyle-result-violations.xml"),
  "utf8",
);

const MVN_VERSION_21 = [
  "Apache Maven 3.10.0 (c43a36b8d67be7e0805a411bc0898af1a51f5472)",
  "Java version: 21.0.13.0.3, vendor: Arch Linux, runtime: /usr/lib/jvm/java-21-openjdk",
  "",
].join("\n");

const SIMPLE_POM = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
    <modelVersion>4.0.0</modelVersion>
    <groupId>com.myapp</groupId>
    <artifactId>myapp</artifactId>
    <version>0.1.0-SNAPSHOT</version>
    <dependencies>
        <dependency>
            <groupId>org.jspecify</groupId>
            <artifactId>jspecify</artifactId>
            <version>1.0.1</version>
        </dependency>
        <dependency>
            <groupId>org.junit.jupiter</groupId>
            <artifactId>junit-jupiter</artifactId>
            <version>5.12.2</version>
            <scope>test</scope>
        </dependency>
    </dependencies>
</project>
`;

const ROOT = "/repo";

function memoryFs(files: Record<string, string>): FileSystem & { files: Map<string, string> } {
  const map = new Map(Object.entries(files).map(([path, text]) => [`${ROOT}/${path}`, text]));
  let copyCounter = 0;
  const isDir = (p: string) => [...map.keys()].some((key) => key.startsWith(`${p}/`));
  return {
    files: map,
    exists: (p) => map.has(p) || isDir(p),
    isDirectory: isDir,
    readDirectory: (p) => [
      ...new Set(
        [...map.keys()]
          .filter((key) => key.startsWith(`${p}/`))
          .map((key) => key.slice(p.length + 1).split("/")[0] ?? ""),
      ),
    ],
    readText(p) {
      const text = map.get(p);
      if (text === undefined) throw new Error(`no such file: ${p}`);
      return text;
    },
    writeText: (p, text) => void map.set(p, text),
    realPath: (p) => p,
    remove: (p) => void map.delete(p),
    copyToTempDir(src, exclude = []) {
      const dest = `/tmp/mem-copy-${String(++copyCounter)}`;
      const excluded = new Set(exclude);
      const prefix = `${src}/`;
      for (const [key, value] of [...map.entries()]) {
        if (!key.startsWith(prefix)) continue;
        const rel = key.slice(prefix.length);
        if (excluded.has(rel.split("/")[0] ?? "")) continue;
        map.set(`${dest}/${rel}`, value);
      }
      return dest;
    },
    removeDirectory(dir) {
      const prefix = `${dir}/`;
      for (const key of [...map.keys()]) {
        if (key === dir || key.startsWith(prefix)) map.delete(key);
      }
    },
  };
}

function memoryGit(fs: FileSystem & { files: Map<string, string> }): Git {
  const snapshots = new Map<string, Map<string, string>>();
  return {
    topLevel: () => ROOT,
    hasTrackedChanges: () => false,
    currentBranch: () => "main",
    resolveCommit: () => "c1",
    mergeBase: () => "c1",
    showFile: () => undefined,
    changedFiles: () => [],
    initSnapshot(dir) {
      const snap = new Map<string, string>();
      const prefix = `${dir}/`;
      for (const [key, value] of fs.files.entries()) {
        if (key.startsWith(prefix)) snap.set(key.slice(prefix.length), value);
      }
      snapshots.set(dir, snap);
      return true;
    },
    ignoredFiles: () => [],
    modifiedFiles(dir) {
      const snap = snapshots.get(dir);
      if (snap === undefined) return undefined;
      const changed: string[] = [];
      for (const [rel, before] of snap.entries()) {
        const after = fs.files.get(`${dir}/${rel}`);
        if (after !== before) changed.push(rel);
      }
      return changed;
    },
  };
}

const SETTINGS: JavaSettings = {
  version: 1,
  language: "java",
  pattern: "hexagonal",
  package: "com.myapp",
  buildTool: "maven",
  baseBranch: "main",
  legacyModules: ["src/main/java/com/myapp/legacy/LegacyService.java"],
};

function portsOf(fs: FileSystem & { files: Map<string, string> }, runner: ProcessRunner): Ports {
  return {
    fs,
    git: memoryGit(fs),
    runner,
    output: { isTerminal: false, write: () => undefined, writeError: () => undefined },
    clock: { now: () => 0 },
    languages: LANGUAGES,
    kit: () => {
      throw new Error("not needed");
    },
  };
}

describe("Java baselines (core, in-memory, real captured fixtures)", () => {
  it("parses real Checkstyle 14.5.0 XML reports (clean and violations)", () => {
    const fs = memoryFs({});
    expect(
      parseCheckstyleXml(fs, ROOT, CHECKSTYLE_CLEAN_XML.replaceAll("<project>", ROOT)),
    ).toEqual({});
    expect(
      parseCheckstyleXml(fs, ROOT, CHECKSTYLE_VIOLATIONS_XML.replaceAll("<project>", ROOT)),
    ).toEqual({
      "src/main/java/com/myapp/legacy/checkstyle_violations.java": {
        "checkstyle:ConstantName": 1,
        "checkstyle:CyclomaticComplexity": 1,
        "checkstyle:LocalVariableName": 1,
        "checkstyle:MemberName": 1,
        "checkstyle:MethodLength": 1,
        "checkstyle:MethodName": 1,
        "checkstyle:MissingJavadocMethod": 2,
        "checkstyle:MissingJavadocType": 1,
        "checkstyle:ParameterNumber": 1,
        "checkstyle:TypeName": 1,
      },
      "src/main/java/com/myapp/core/WarnIssues.java": {
        "checkstyle:MissingJavadocMethod": 1,
      },
      "src/main/java/com/myapp/core/BadFormatTwo.java": {
        "checkstyle:MissingJavadocMethod": 1,
      },
      "src/main/java/com/myapp/core/BadFormatOne.java": {
        "checkstyle:MissingJavadocMethod": 1,
      },
    });
  });

  it("counts real Error Prone diagnostics and separates [NullAway] findings", () => {
    const fs = memoryFs({});
    const output = CAPTURED.compile.failWarningsMode.stdout.replaceAll("<project>", ROOT);
    const { errorProne, nullAway } = countErrorProneDiagnostics(fs, ROOT, output);

    expect(errorProne).toEqual({
      "src/main/java/com/myapp/core/ErrorProneAndNullIssues.java": {
        "errorprone:ArrayEquals": 1,
        "errorprone:InvalidPatternSyntax": 1,
      },
      "src/main/java/com/myapp/core/WarnIssues.java": {
        "errorprone:MissingOverride": 1,
      },
    });
    expect(nullAway.map((d) => `${d.file}:${String(d.line)}:${String(d.column)}`)).toEqual([
      "src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:37:8",
      "src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:47:20",
    ]);
  });

  it("extracts compiler and Checkstyle lines for uncovered rules, including continuations and NullAway", () => {
    const fs = memoryFs({});
    const compilerOut = CAPTURED.compile.failWarningsMode.stdout.replaceAll("<project>", ROOT);
    expect(
      uncoveredCompilerLines(fs, ROOT, compilerOut, [
        {
          file: "src/main/java/com/myapp/core/ErrorProneAndNullIssues.java",
          rule: "errorprone:InvalidPatternSyntax",
          extra: 1,
        },
      ]),
    ).toEqual([
      `[WARNING] ${ROOT}/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:[16,23] [InvalidPatternSyntax] Invalid syntax used for a regular expression: Unclosed character class near index 8`,
      "  [unclosed",
      "          ^",
      "    (see https://errorprone.info/bugpattern/InvalidPatternSyntax)",
      `[WARNING] ${ROOT}/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:[37,8] [NullAway] returning @Nullable expression from method with @NonNull return type`,
      "    (see http://t.uber.com/nullaway )",
      `[WARNING] ${ROOT}/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:[47,20] [NullAway] dereferenced expression 'maybe' is @Nullable`,
      "    (see http://t.uber.com/nullaway )",
    ]);

    const csOut = [
      CAPTURED.checkstyle.fail.stdout.replaceAll("<project>", ROOT),
      `[ERROR] ${ROOT}/src/main/java/com/myapp/core/NoCol.java:10: Line is too long. [LineLengthCheck]`,
    ].join("\n");
    expect(
      uncoveredCheckstyleLines(fs, ROOT, csOut, [
        {
          file: "src/main/java/com/myapp/legacy/checkstyle_violations.java",
          rule: "checkstyle:MissingJavadocMethod",
          extra: 1,
        },
        {
          file: "src/main/java/com/myapp/core/NoCol.java",
          rule: "checkstyle:LineLength",
          extra: 1,
        },
      ]),
    ).toEqual([
      `[ERROR] ${ROOT}/src/main/java/com/myapp/legacy/checkstyle_violations.java:8:5: Missing a Javadoc comment for 'Bad_Method'. [MissingJavadocMethod]`,
      `[ERROR] ${ROOT}/src/main/java/com/myapp/legacy/checkstyle_violations.java:27:5: Missing a Javadoc comment for 'tooLongMethod'. [MissingJavadocMethod]`,
      `[ERROR] ${ROOT}/src/main/java/com/myapp/core/NoCol.java:10: Line is too long. [LineLengthCheck]`,
    ]);
  });

  it("records baselines without NullAway, detects stale entries, shrinks them, and reports debt", () => {
    const fs = memoryFs({
      "src/main/java/com/myapp/core/BadFormatOne.java": "package com.myapp.core;\nclass A{}\n",
      "src/main/java/com/myapp/legacy/LegacyService.java":
        "package com.myapp.legacy;\npublic class LegacyService {}\n",
      "target/old-artifact.txt": "must not be copied",
    });
    let copiedTarget = false;
    const runner: ProcessRunner = {
      run(_command, args, cwd) {
        if (args.includes("spotless:apply")) {
          copiedTarget = fs.exists(`${cwd}/target/old-artifact.txt`);
          fs.writeText(
            `${cwd}/src/main/java/com/myapp/core/BadFormatOne.java`,
            "package com.myapp.core;\n\nclass A {}\n",
          );
          return CAPTURED.spotless.pass;
        }
        if (args.includes("test-compile")) {
          fs.writeText(`${cwd}/target/test-classes/com/myapp/NumenorArchitectureTest.class`, "x");
          return {
            ...CAPTURED.compile.failWarningsMode,
            stdout: CAPTURED.compile.failWarningsMode.stdout.replaceAll("<project>", cwd),
          };
        }
        if (args.includes("checkstyle:check")) {
          fs.writeText(
            `${cwd}/${CHECKSTYLE_REPORT}`,
            CHECKSTYLE_VIOLATIONS_XML.replaceAll("<project>", cwd),
          );
          return CAPTURED.checkstyle.fail;
        }
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    };
    const ports = portsOf(fs, runner);

    const recorded = recordJavaBaselines(ports, ROOT, SETTINGS);
    expect(copiedTarget).toBe(false);
    expect(recorded).toEqual({
      format: 1,
      lint: 17,
      filesWritten: [JAVA_FORMAT_BASELINE, JAVA_LINT_BASELINE],
    });
    expect(fs.exists(`${ROOT}/target/test-classes/com/myapp/NumenorArchitectureTest.class`)).toBe(
      false,
    );
    expect(fs.readText(`${ROOT}/${JAVA_LINT_BASELINE}`)).not.toContain("NullAway");
    expect(JSON.parse(fs.readText(`${ROOT}/${JAVA_FORMAT_BASELINE}`))).toEqual({
      files: ["src/main/java/com/myapp/core/BadFormatOne.java"],
    });

    const report = debtReport(ports, ROOT, SETTINGS);
    expect(report).toContain("src/main/java/com/myapp/legacy/checkstyle_violations.java (11)");
    expect(report).toContain("src/main/java/com/myapp/core/BadFormatOne.java (2)");
    expect(report).toContain("  format: not yet formatted");
    expect(report).toContain("  lint: checkstyle:MissingJavadocMethod");
    expect(report).toContain("src/main/java/com/myapp/legacy/LegacyService.java (1)");
    expect(report).toContain("  architecture: legacy module outside the layers");
    expect(report).toMatch(
      /format: 1\n {2}lint: 17\n {2}types: 0\n {2}architecture: 1\n {2}overall: 19/,
    );

    // Simulate everything clean: every baselined entry is stale.
    fs.writeText(
      `${ROOT}/${CHECKSTYLE_REPORT}`,
      CHECKSTYLE_CLEAN_XML.replaceAll("<project>", ROOT),
    );
    const runs = new Map<string, StepRun>([
      [JAVA_STEP_NAMES.format, { exitCode: 0, stdout: "", stderr: "", files: [] }],
      [JAVA_STEP_NAMES.compile, { exitCode: 0, stdout: "", stderr: "" }],
      [JAVA_STEP_NAMES.checkstyle, { exitCode: 0, stdout: "", stderr: "" }],
    ]);
    const formatStale = findStaleJava(ports, ROOT, "format", runs);
    const lintStale = findStaleJava(ports, ROOT, "lint", runs);
    const typeStale = findStaleJava(ports, ROOT, "types", runs);
    expect(formatStale.error).toBeUndefined();
    expect(lintStale.error).toBeUndefined();
    expect(typeStale).toEqual({ stale: [] });
    expect(formatStale.stale).toHaveLength(1);
    expect(lintStale.stale).toHaveLength(16);

    // Shrink against clean tools removes the baseline files completely.
    const cleanRunner: ProcessRunner = {
      run(_command, args, cwd) {
        if (args.includes("checkstyle:check")) {
          fs.writeText(
            `${cwd}/${CHECKSTYLE_REPORT}`,
            CHECKSTYLE_CLEAN_XML.replaceAll("<project>", cwd),
          );
        }
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    };
    const shrunk = shrinkJavaBaselines(portsOf(fs, cleanRunner), ROOT, "0.4.0", SETTINGS);
    expect(shrunk.error).toBeUndefined();
    expect(shrunk.stale).toHaveLength(17);
    expect(fs.exists(`${ROOT}/${JAVA_FORMAT_BASELINE}`)).toBe(false);
    expect(fs.exists(`${ROOT}/${JAVA_LINT_BASELINE}`)).toBe(false);
  });

  it("reports an error instead of guessing when a tool fails during stale measurement", () => {
    const fs = memoryFs({
      [JAVA_FORMAT_BASELINE]: JSON.stringify({
        files: ["src/main/java/com/myapp/core/A.java"],
      }),
    });
    const ports = portsOf(fs, { run: () => ({ exitCode: 1, stdout: "", stderr: "boom" }) });
    const runs = new Map<string, StepRun>([
      [JAVA_STEP_NAMES.format, { exitCode: 1, stdout: "", stderr: "boom" }],
    ]);
    const stale = findStaleJava(ports, ROOT, "format", runs);
    expect(stale.error).toContain("spotless");
    expect(findStaleJava(ports, ROOT, "lint", runs)).toEqual({ stale: [] });
    expect(findStaleJava(ports, ROOT, "types", runs)).toEqual({ stale: [] });
  });

  it("partially shrinks a rule count without removing remaining violations or growing other rules", () => {
    const fs = memoryFs({
      "src/main/java/com/myapp/legacy/LegacyService.java": "package com.myapp.legacy;\n",
      [JAVA_LINT_BASELINE]: JSON.stringify({
        files: {
          "src/main/java/com/myapp/legacy/A.java": {
            "checkstyle:MissingJavadocMethod": 2,
            "errorprone:ArrayEquals": 1,
          },
        },
      }),
    });
    const runner: ProcessRunner = {
      run(_command, args, cwd) {
        if (args.includes("test-compile")) {
          // ArrayEquals grew from 1 to 2; shrink must keep 1 (never grow the baseline).
          return {
            exitCode: 0,
            stdout: [
              `[WARNING] ${cwd}/src/main/java/com/myapp/legacy/A.java:[10,5] [ArrayEquals] msg`,
              `[WARNING] ${cwd}/src/main/java/com/myapp/legacy/A.java:[12,5] [ArrayEquals] msg`,
            ].join("\n"),
            stderr: "",
          };
        }
        if (args.includes("checkstyle:check")) {
          // MissingJavadocMethod dropped from 2 to 1; shrink must lower it to 1.
          fs.writeText(
            `${cwd}/${CHECKSTYLE_REPORT}`,
            [
              '<?xml version="1.0" encoding="UTF-8"?>',
              '<checkstyle version="14.5.0">',
              `<file name="${cwd}/src/main/java/com/myapp/legacy/A.java">`,
              '<error line="5" column="1" severity="error" message="Missing Javadoc" source="com.puppycrawl.tools.checkstyle.checks.javadoc.MissingJavadocMethodCheck"/>',
              "</file>",
              "</checkstyle>",
            ].join("\n"),
          );
          return { exitCode: 1, stdout: "", stderr: "" };
        }
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    };

    const shrunk = shrinkJavaBaselines(portsOf(fs, runner), ROOT, "0.4.0", SETTINGS);
    expect(shrunk.error).toBeUndefined();
    expect(shrunk.stale).toEqual([
      {
        kind: "lint",
        file: "src/main/java/com/myapp/legacy/A.java",
        rule: "checkstyle:MissingJavadocMethod",
      },
    ]);
    expect(JSON.parse(fs.readText(`${ROOT}/${JAVA_LINT_BASELINE}`))).toEqual({
      files: {
        "src/main/java/com/myapp/legacy/A.java": {
          "checkstyle:MissingJavadocMethod": 1,
          "errorprone:ArrayEquals": 1,
        },
      },
    });
  });
});

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function sh(cwd: string, command: string, ...args: string[]): string {
  const run = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`${command} ${args.join(" ")}: ${run.stderr}`);
  return run.stdout;
}

function write(dir: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
}

function commit(dir: string, message: string): void {
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", message);
}

function listJavaFiles(dir: string): string[] {
  const found: string[] = [];
  function walk(rel: string): void {
    const abs = join(dir, rel);
    if (!existsSync(abs)) return;
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      const next = `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!entry.name.startsWith(".")) walk(next);
      } else if (entry.name.endsWith(".java")) {
        found.push(next);
      }
    }
  }
  walk("src");
  return found.sort();
}

interface ReplayObserver {
  readonly spotlessDirs: string[];
  readonly spotlessSawTarget: boolean[];
}

/**
 * Replays the real Java tools' output formats driven by comment markers in `.java` files:
 * - `// @ugly` -> `spotless:apply` reformats the file in its working directory (the throwaway copy)
 * - `// @cs <RuleName>` -> emitted as `<error source="com.puppycrawl.tools.checkstyle.checks.<RuleName>Check"/>`
 *   in `target/checkstyle-result.xml` (exitCode 1 when any exist, 0 when none)
 * - `// @ep <CheckName>` -> emitted as `[WARNING] <absPath>:[line,col] [<CheckName>] msg`
 * - `// @nullaway` -> emitted as `[WARNING] <absPath>:[line,col] [NullAway] returning @Nullable`
 */
function javaReplayRunner(observer?: ReplayObserver): ProcessRunner {
  const extractMarkers = (cwd: string, tag: string): [string, number, string][] => {
    const found: [string, number, string][] = [];
    const pattern = new RegExp(`// @${tag}(?: (\\S+))?`, "g");
    for (const rel of listJavaFiles(cwd)) {
      const lines = readFileSync(join(cwd, rel), "utf8").split("\n");
      lines.forEach((line, idx) => {
        for (const match of line.matchAll(pattern)) {
          found.push([rel, idx + 1, match[1] ?? ""]);
        }
      });
    }
    return found;
  };

  return {
    run(_command, args, cwd) {
      if (args.includes("--version")) {
        return { exitCode: 0, stdout: MVN_VERSION_21, stderr: "" };
      }
      if (args.includes("dependency:tree")) {
        return {
          ...CAPTURED.dependencyTree.boot3,
          stdout: CAPTURED.dependencyTree.boot3.stdout.replaceAll("<project>", cwd),
        };
      }
      if (args.includes("spotless:apply")) {
        observer?.spotlessDirs.push(cwd);
        observer?.spotlessSawTarget.push(existsSync(join(cwd, "target")));
        for (const rel of listJavaFiles(cwd)) {
          const abs = join(cwd, rel);
          const text = readFileSync(abs, "utf8");
          if (text.includes("// @ugly")) {
            writeFileSync(abs, text.replaceAll("// @ugly", "// formatted by spotless"));
          }
        }
        return {
          ...CAPTURED.spotless.pass,
          stdout: CAPTURED.spotless.pass.stdout.replaceAll("<project>", cwd),
        };
      }
      if (args.includes("test-compile")) {
        // Simulate Maven compiling the kit's architecture test class into target/test-classes.
        write(cwd, {
          "target/test-classes/com/myapp/NumenorArchitectureTest.class": "compiled-bytecode",
        });
        const epLines = extractMarkers(cwd, "ep").map(
          ([rel, line, check]) =>
            `[WARNING] ${join(cwd, rel)}:[${String(line)},5] [${check}] Finding for ${check}`,
        );
        const nullLines = extractMarkers(cwd, "nullaway").map(
          ([rel, line]) =>
            `[WARNING] ${join(cwd, rel)}:[${String(line)},8] [NullAway] returning @Nullable expression from method with @NonNull return type`,
        );
        const all = [...epLines, ...nullLines];
        const baseStdout = CAPTURED.compile.pass.stdout.replaceAll("<project>", cwd);
        return {
          exitCode: 0,
          stdout: all.length === 0 ? baseStdout : `${all.join("\n")}\n${baseStdout}`,
          stderr: "",
        };
      }
      if (args.includes("checkstyle:check")) {
        const csMarkers = extractMarkers(cwd, "cs");
        const byFile = new Map<string, [number, string][]>();
        for (const rel of listJavaFiles(cwd)) {
          if (rel.startsWith("src/main/java/")) byFile.set(rel, []);
        }
        for (const [rel, line, rule] of csMarkers) {
          if (!rel.startsWith("src/main/java/")) continue;
          const list = byFile.get(rel) ?? [];
          list.push([line, rule]);
          byFile.set(rel, list);
        }
        const xmlLines = [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<checkstyle version="14.5.0">',
        ];
        for (const [rel, errors] of byFile.entries()) {
          xmlLines.push(`<file name="${join(cwd, rel)}">`);
          for (const [line, rule] of errors) {
            xmlLines.push(
              `<error line="${String(line)}" column="1" severity="error" message="Violation of ${rule}." source="com.puppycrawl.tools.checkstyle.checks.${rule}Check"/>`,
            );
          }
          xmlLines.push("</file>");
        }
        xmlLines.push("</checkstyle>", "");
        write(cwd, { [CHECKSTYLE_REPORT]: xmlLines.join("\n") });
        const consoleLines = csMarkers
          .filter(([rel]) => rel.startsWith("src/main/java/"))
          .map(
            ([rel, line, rule]) =>
              `[ERROR] ${join(cwd, rel)}:${String(line)}:1: Violation of ${rule}. [${rule}]`,
          );
        return csMarkers.length > 0
          ? {
              exitCode: 1,
              stdout: [
                ...consoleLines,
                `[ERROR] Failed during checkstyle execution: There are ${String(csMarkers.length)} errors reported by Checkstyle 14.5.0.`,
                "",
              ].join("\n"),
              stderr: "",
            }
          : {
              ...CAPTURED.checkstyle.pass,
              stdout: CAPTURED.checkstyle.pass.stdout.replaceAll("<project>", cwd),
            };
      }
      if (args.includes("-Dgroups=numenor-architecture")) {
        return {
          ...CAPTURED.archunit.pass,
          stdout: CAPTURED.archunit.pass.stdout.replaceAll("<project>", cwd),
        };
      }
      if (args.includes("-DexcludedGroups=numenor-architecture")) {
        return {
          ...CAPTURED.tests.pass,
          stdout: CAPTURED.tests.pass.stdout.replaceAll("<project>", cwd),
        };
      }
      return { exitCode: 0, stdout: "", stderr: "" };
    },
  };
}

function makeJavaRepo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "numenor-java-baseline-"));
  temps.push(dir);
  sh(dir, "git", "init", "-q", "-b", "main");
  sh(dir, "git", "config", "user.email", "t@example.com");
  sh(dir, "git", "config", "user.name", "t");
  write(dir, {
    ".gitignore": "target/\nnode_modules/\n",
    "pom.xml": SIMPLE_POM,
    ...files,
  });
  commit(dir, "start");
  return dir;
}

function runCli(dir: string, runner: ProcessRunner, ...args: string[]) {
  return main(args, { version: "0.4.0", cwd: dir, ports: { runner } });
}

const INIT_ARGS = ["init", "--java", "--pattern", "hexagonal", "--package", "com.myapp"];

describe("Java baselines (CLI end to end with replayed output)", () => {
  it("init on a project with 40 formatting and lint problems records them and the check then passes", () => {
    const files: Record<string, string> = {};
    // 15 unformatted files + 15 Checkstyle violations + 10 Error Prone diagnostics = 40 problems
    for (let i = 1; i <= 15; i++) {
      const n = String(i).padStart(2, "0");
      const markers = [
        "// @ugly",
        "// @cs MissingJavadocType",
        ...(i <= 10 ? ["// @ep MissingOverride"] : []),
      ].join("\n");
      files[`src/main/java/com/myapp/legacy/Legacy${n}.java`] =
        `package com.myapp.legacy;\n${markers}\npublic class Legacy${n} {}\n`;
    }
    const dir = makeJavaRepo(files);
    const runner = javaReplayRunner();

    const init = runCli(
      dir,
      runner,
      "init",
      "--java",
      "--pattern",
      "hexagonal",
      "--package",
      "com.myapp",
    );
    expect(init.exitCode).toBe(0);
    expect(init.stderr).toBe("");
    expect(init.stdout).toContain("Baselines: 25 lint violations, 15 unformatted files.");
    expect(init.stdout).toContain("The check passed: all 11 steps");

    const formatBaseline = JSON.parse(readFileSync(join(dir, JAVA_FORMAT_BASELINE), "utf8")) as {
      files: string[];
    };
    expect(formatBaseline.files).toHaveLength(15);

    const lintBaseline = JSON.parse(readFileSync(join(dir, JAVA_LINT_BASELINE), "utf8")) as {
      files: JavaLintCounts;
    };
    const totalLint = Object.values(lintBaseline.files)
      .flatMap((rules) => Object.values(rules))
      .reduce((sum, n) => sum + n, 0);
    expect(totalLint).toBe(25);
    expect(formatBaseline.files.length + totalLint).toBe(40);

    commit(dir, "adopt");

    const check = runCli(dir, runner, "check");
    expect(check.exitCode).toBe(0);
    expect(check.stdout).toContain("All 11 steps passed, 1 skipped.");
  });

  it("fails on a new violation in a baselined file; fixing one makes its entry stale until --shrink", () => {
    const dir = makeJavaRepo({
      "src/main/java/com/myapp/legacy/LegacyA.java": [
        "package com.myapp.legacy;",
        "// @ugly",
        "// @cs MissingJavadocType",
        "// @ep ArrayEquals",
        "public class LegacyA {}",
        "",
      ].join("\n"),
      "src/main/java/com/myapp/legacy/LegacyB.java": [
        "package com.myapp.legacy;",
        "// @cs TypeName",
        "// @ep MissingOverride",
        "public class LegacyB {}",
        "",
      ].join("\n"),
    });
    const runner = javaReplayRunner();
    const init = runCli(
      dir,
      runner,
      "init",
      "--java",
      "--pattern",
      "hexagonal",
      "--package",
      "com.myapp",
    );
    expect(init.exitCode).toBe(0);
    commit(dir, "adopt");

    // 1. Add a new Error Prone violation, a new Checkstyle violation, and formatting issue in baselined/clean files.
    write(dir, {
      "src/main/java/com/myapp/legacy/LegacyA.java": [
        "package com.myapp.legacy;",
        "// @ugly",
        "// @cs MissingJavadocType",
        "// @cs MissingJavadocType",
        "// @ep ArrayEquals",
        "// @ep ArrayEquals",
        "public class LegacyA {}",
        "",
      ].join("\n"),
      "src/main/java/com/myapp/legacy/LegacyB.java": [
        "package com.myapp.legacy;",
        "// @ugly",
        "// @cs TypeName",
        "// @ep MissingOverride",
        "public class LegacyB {}",
        "",
      ].join("\n"),
    });
    const withNew = runCli(dir, runner, "check");
    expect(withNew.exitCode).toBe(1);
    expect(withNew.stdout).toMatch(/FAILED {3}spotless \(/);
    expect(withNew.stdout).toContain("  src/main/java/com/myapp/legacy/LegacyB.java");
    expect(withNew.stdout).toMatch(/FAILED {3}clean test-compile \(/);
    expect(withNew.stdout).toContain(
      "clean test-compile: Error Prone diagnostics not covered by the lint baseline:",
    );
    expect(withNew.stdout).toContain(
      "src/main/java/com/myapp/legacy/LegacyA.java:[5,5] [ArrayEquals]",
    );
    expect(withNew.stdout).toContain(
      "src/main/java/com/myapp/legacy/LegacyA.java:[6,5] [ArrayEquals]",
    );
    expect(withNew.stdout).not.toContain("[MissingOverride]");
    expect(withNew.stdout).toMatch(/FAILED {3}checkstyle:check \(/);
    expect(withNew.stdout).toContain(
      "checkstyle:check: violations not covered by the lint baseline:",
    );
    expect(withNew.stdout).toContain(
      "src/main/java/com/myapp/legacy/LegacyA.java:3:1: Violation of MissingJavadocType. [MissingJavadocType]",
    );
    expect(withNew.stdout).toContain(
      "src/main/java/com/myapp/legacy/LegacyA.java:4:1: Violation of MissingJavadocType. [MissingJavadocType]",
    );
    expect(withNew.stdout).not.toContain("[TypeName]");

    // 2. Fix LegacyA completely (format + Checkstyle + Error Prone) while leaving LegacyB unchanged.
    write(dir, {
      "src/main/java/com/myapp/legacy/LegacyA.java":
        "package com.myapp.legacy;\n\n/** Clean. */\npublic class LegacyA {}\n",
      "src/main/java/com/myapp/legacy/LegacyB.java": [
        "package com.myapp.legacy;",
        "// @cs TypeName",
        "// @ep MissingOverride",
        "public class LegacyB {}",
        "",
      ].join("\n"),
    });

    const staleCheck = runCli(dir, runner, "check");
    expect(staleCheck.exitCode).toBe(1);
    expect(staleCheck.stdout).toContain("lint baseline has no stale entries: FAILED");
    expect(staleCheck.stdout).toContain(
      "lint baseline: src/main/java/com/myapp/legacy/LegacyA.java checkstyle:MissingJavadocType (no violation)",
    );
    expect(staleCheck.stdout).toContain(
      "lint baseline: src/main/java/com/myapp/legacy/LegacyA.java errorprone:ArrayEquals (no violation)",
    );
    expect(staleCheck.stdout).toContain("format baseline has no stale entries: FAILED");
    expect(staleCheck.stdout).toContain(
      "format baseline: src/main/java/com/myapp/legacy/LegacyA.java (already formatted)",
    );
    expect(staleCheck.stdout).toContain("Run `numenor baseline --shrink` to remove them.");

    // 3. Shrink removes the 3 stale entries, deletes compiled arch test, and leaves LegacyB intact.
    const shrink = runCli(dir, runner, "baseline", "--shrink");
    expect(shrink.exitCode).toBe(0);
    expect(shrink.stdout).toContain("Removed 3 stale baseline entries:");
    expect(
      existsSync(join(dir, "target/test-classes/com/myapp/NumenorArchitectureTest.class")),
    ).toBe(false);
    expect(existsSync(join(dir, JAVA_FORMAT_BASELINE))).toBe(false);
    expect(JSON.parse(readFileSync(join(dir, JAVA_LINT_BASELINE), "utf8"))).toEqual({
      files: {
        "src/main/java/com/myapp/legacy/LegacyB.java": {
          "checkstyle:TypeName": 1,
          "errorprone:MissingOverride": 1,
        },
      },
    });

    // 4. Check now passes.
    const afterShrink = runCli(dir, runner, "check");
    expect(afterShrink.exitCode).toBe(0);
    expect(afterShrink.stdout).toContain("All 11 steps passed, 1 skipped.");
  });

  it("records all 35 unformatted files (> 32) in format.json while leaving project files, git state and temp copies clean", () => {
    const files: Record<string, string> = {};
    for (let i = 1; i <= 35; i++) {
      const n = String(i).padStart(2, "0");
      files[`src/main/java/com/myapp/legacy/Unf${n}.java`] =
        `package com.myapp.legacy;\n// @ugly\npublic class Unf${n}{public int f(){return ${String(i)};}}\n`;
    }
    for (let i = 1; i <= 5; i++) {
      files[`src/main/java/com/myapp/legacy/Clean0${String(i)}.java`] =
        `package com.myapp.legacy;\n\n/** Clean. */\npublic class Clean0${String(i)} {}\n`;
    }
    const dir = makeJavaRepo(files);
    // Create a target/ folder to verify it is excluded from the copy.
    write(dir, { "target/sentinel.txt": "do not copy" });

    const beforeSources = Object.fromEntries(
      Object.keys(files).map((file) => [file, readFileSync(join(dir, file), "utf8")]),
    );
    const observer: ReplayObserver = { spotlessDirs: [], spotlessSawTarget: [] };
    const runner = javaReplayRunner(observer);

    const init = runCli(
      dir,
      runner,
      "init",
      "--java",
      "--pattern",
      "hexagonal",
      "--package",
      "com.myapp",
    );
    expect(init.exitCode).toBe(0);
    expect(init.stdout).toContain("Baselines: 0 lint violations, 35 unformatted files.");

    const formatBaseline = JSON.parse(readFileSync(join(dir, JAVA_FORMAT_BASELINE), "utf8")) as {
      files: string[];
    };
    expect(formatBaseline.files).toHaveLength(35);
    expect(formatBaseline.files[0]).toBe("src/main/java/com/myapp/legacy/Unf01.java");
    expect(formatBaseline.files[34]).toBe("src/main/java/com/myapp/legacy/Unf35.java");

    // Every source file in the project folder is untouched, target/ was never copied, and copies were removed.
    for (const [file, text] of Object.entries(beforeSources)) {
      expect(readFileSync(join(dir, file), "utf8")).toBe(text);
    }
    expect(observer.spotlessDirs.length).toBeGreaterThanOrEqual(2);
    for (const copyDir of observer.spotlessDirs) {
      expect(copyDir).not.toBe(dir);
      expect(existsSync(copyDir)).toBe(false);
    }
    expect(observer.spotlessSawTarget.every((saw) => !saw)).toBe(true);

    commit(dir, "adopt");
    const statusBefore = sh(dir, "git", "status", "--porcelain");
    expect(statusBefore).toBe("");

    const check = runCli(dir, runner, "check");
    expect(check.exitCode).toBe(0);
    expect(check.stdout).toContain("All 11 steps passed, 1 skipped.");
    expect(sh(dir, "git", "status", "--porcelain")).toBe("");
    for (const [file, text] of Object.entries(beforeSources)) {
      expect(readFileSync(join(dir, file), "utf8")).toBe(text);
    }
    for (const copyDir of observer.spotlessDirs) {
      expect(existsSync(copyDir)).toBe(false);
    }
  });

  it("finds an unformatted file that git tracks although .gitignore matches it", () => {
    const dir = makeJavaRepo({ ".gitignore": "target/\nout/\n" });
    const runner = javaReplayRunner();
    expect(runCli(dir, runner, ...INIT_ARGS).exitCode).toBe(0);
    const file = "src/main/java/com/myapp/legacy/out/Tracked.java";
    write(dir, { [file]: "package com.myapp.legacy.out;\n// @ugly\npublic class Tracked {}\n" });
    sh(dir, "git", "add", "-f", file);
    commit(dir, "adopt");

    const check = runCli(dir, runner, "check");
    expect(check.stdout).toContain(
      `spotless: unformatted files not in the format baseline:\n  ${file}`,
    );
  });

  it("formats a copy that keeps the parent poms and .mvn settings above the project", () => {
    const withParent = (pom: string, parent: string) =>
      pom.replace("<groupId>", `<parent>${parent}</parent>\n    <groupId>`);
    const repo = makeJavaRepo({
      "pom.xml": withParent(SIMPLE_POM, "<relativePath>build/parent</relativePath>"),
      "build/parent/pom.xml": withParent(
        SIMPLE_POM,
        "<!-- <relativePath>../x</relativePath> --><relativePath/>",
      ),
      "build/pom.xml": "not a parent",
      ".mvn/maven.config": "-Drevision=1\n",
      "other/src/main/java/Other.java": "// @ugly\n",
      "app/pom.xml": withParent(SIMPLE_POM, "<artifactId>up</artifactId>"),
      "app/src/main/java/com/myapp/legacy/A.java":
        "package com.myapp.legacy;\n// @ugly\npublic class A {}\n",
    });
    const replay = javaReplayRunner();
    const copies: { readonly cwd: string; readonly present: readonly boolean[] }[] = [];
    const above = [
      "../pom.xml",
      "../build/parent/pom.xml",
      "../.mvn/maven.config",
      "../build/pom.xml",
      "../other",
    ];
    const runner: ProcessRunner = {
      run(command, args, cwd) {
        if (args.includes("spotless:apply")) {
          copies.push({ cwd, present: above.map((path) => existsSync(join(cwd, path))) });
        }
        return replay.run(command, args, cwd);
      },
    };
    const dir = join(repo, "app");

    const init = runCli(dir, runner, ...INIT_ARGS);
    expect(init.stderr).toBe("");
    expect(JSON.parse(readFileSync(join(dir, JAVA_FORMAT_BASELINE), "utf8"))).toEqual({
      files: ["src/main/java/com/myapp/legacy/A.java"],
    });
    expect(copies.length).toBeGreaterThan(0);
    for (const { cwd, present } of copies) {
      expect(cwd.startsWith(repo)).toBe(false);
      expect(present).toEqual([true, true, true, false, false]);
      expect(existsSync(dirname(cwd))).toBe(false);
    }
  });

  it("counts only the diagnostics the baseline does not cover in the compile step's summary", () => {
    const file = "src/main/java/com/myapp/legacy/A.java";
    const source = (markers: string) =>
      `package com.myapp.legacy;\n${markers}\npublic class A {}\n`;
    const dir = makeJavaRepo({ [file]: source("// @ep ArrayEquals\n// @ep MissingOverride") });
    const runner = javaReplayRunner();
    expect(runCli(dir, runner, ...INIT_ARGS).exitCode).toBe(0);
    commit(dir, "adopt");
    write(dir, {
      [file]: source("// @ep ArrayEquals\n// @ep ArrayEquals\n// @ep MissingOverride"),
    });

    const check = runCli(dir, runner, "check");
    expect(check.stdout).toContain(
      "  clean test-compile (exit code 0: 1 diagnostic (ArrayEquals))",
    );
  });

  it("never baselines a [NullAway] finding at adoption or later, and always fails the check", () => {
    const dir = makeJavaRepo({
      "src/main/java/com/myapp/core/package-info.java":
        "@NullMarked\npackage com.myapp.core;\n\nimport org.jspecify.annotations.NullMarked;\n",
      "src/main/java/com/myapp/core/CoreIssues.java": [
        "package com.myapp.core;",
        "// @ep ArrayEquals",
        "// @nullaway",
        "/** Core class. */",
        "public class CoreIssues {}",
        "",
      ].join("\n"),
    });
    const runner = javaReplayRunner();

    const init = runCli(
      dir,
      runner,
      "init",
      "--java",
      "--pattern",
      "hexagonal",
      "--package",
      "com.myapp",
    );
    expect(init.exitCode).toBe(0);
    expect(init.stdout).toContain("Baselines: 1 lint violations, 0 unformatted files.");
    expect(init.stdout).toContain("WARNING: the check fails right after adoption");
    expect(init.stdout).toContain("clean test-compile");
    expect(init.stdout).toContain("NullAway");

    const lintJson = readFileSync(join(dir, JAVA_LINT_BASELINE), "utf8");
    expect(lintJson).not.toContain("NullAway");
    expect(JSON.parse(lintJson)).toEqual({
      files: {
        "src/main/java/com/myapp/core/CoreIssues.java": {
          "errorprone:ArrayEquals": 1,
        },
      },
    });

    commit(dir, "adopt");

    const failedCheck = runCli(dir, runner, "check");
    expect(failedCheck.exitCode).toBe(1);
    expect(failedCheck.stdout).toContain("1 [NullAway] diagnostic found (never baselined):");
    expect(failedCheck.stdout).toMatch(/FAILED {3}clean test-compile \(/);

    // Even if someone manually puts NullAway into lint.json, [NullAway] still fails.
    write(dir, {
      [JAVA_LINT_BASELINE]: JSON.stringify(
        {
          files: {
            "src/main/java/com/myapp/core/CoreIssues.java": {
              "errorprone:ArrayEquals": 1,
              "errorprone:NullAway": 1,
              NullAway: 1,
            },
          },
        },
        null,
        2,
      ),
    });
    const manualBaseline = runCli(dir, runner, "check");
    expect(manualBaseline.exitCode).toBe(1);
    expect(manualBaseline.stdout).toContain("1 [NullAway] diagnostic found (never baselined):");

    // Fixing the [NullAway] issue (and restoring lint.json) lets the check pass, and adding one later fails again.
    write(dir, {
      [JAVA_LINT_BASELINE]: lintJson,
      "src/main/java/com/myapp/core/CoreIssues.java": [
        "package com.myapp.core;",
        "// @ep ArrayEquals",
        "/** Core class. */",
        "public class CoreIssues {}",
        "",
      ].join("\n"),
    });
    expect(runCli(dir, runner, "check").exitCode).toBe(0);

    write(dir, {
      "src/main/java/com/myapp/core/LaterNull.java": [
        "package com.myapp.core;",
        "// @nullaway",
        "/** New class with null bug. */",
        "public class LaterNull {}",
        "",
      ].join("\n"),
    });
    const laterFail = runCli(dir, runner, "check");
    expect(laterFail.exitCode).toBe(1);
    expect(laterFail.stdout).toContain(
      "src/main/java/com/myapp/core/LaterNull.java:[2,8] [NullAway]",
    );
  });

  it("--report lists per-file debt and totals with legacy modules, and moving a legacy class into a layer then --shrink shrinks the report and passes", () => {
    const dir = makeJavaRepo({
      "src/main/java/com/myapp/legacy/LegacyOne.java": [
        "package com.myapp.legacy;",
        "// @ugly",
        "// @cs MissingJavadocType",
        "// @ep MissingOverride",
        "public class LegacyOne {}",
        "",
      ].join("\n"),
      "src/main/java/com/myapp/legacy/LegacyTwo.java": [
        "package com.myapp.legacy;",
        "// @cs TypeName",
        "public class LegacyTwo {}",
        "",
      ].join("\n"),
    });
    const runner = javaReplayRunner();

    const init = runCli(
      dir,
      runner,
      "init",
      "--java",
      "--pattern",
      "hexagonal",
      "--package",
      "com.myapp",
    );
    expect(init.exitCode).toBe(0);
    commit(dir, "adopt");

    const beforeReport = runCli(dir, runner, "baseline", "--report");
    expect(beforeReport.exitCode).toBe(0);
    expect(beforeReport.stdout).toContain("src/main/java/com/myapp/legacy/LegacyOne.java (4)");
    expect(beforeReport.stdout).toContain("  format: not yet formatted");
    expect(beforeReport.stdout).toContain(
      "  lint: checkstyle:MissingJavadocType, errorprone:MissingOverride",
    );
    expect(beforeReport.stdout).toContain("  architecture: legacy module outside the layers");
    expect(beforeReport.stdout).toContain("src/main/java/com/myapp/legacy/LegacyTwo.java (2)");
    expect(beforeReport.stdout).toMatch(
      /format: 1\n {2}lint: 3\n {2}types: 0\n {2}architecture: 2\n {2}overall: 6/,
    );

    // Move LegacyOne into core (cleanly formatted and without lint violations).
    rmSync(join(dir, "src/main/java/com/myapp/legacy/LegacyOne.java"));
    write(dir, {
      "src/main/java/com/myapp/core/MovedOne.java":
        "package com.myapp.core;\n\n/** Moved into core. */\npublic class MovedOne {}\n",
    });

    const staleBeforeShrink = runCli(dir, runner, "check");
    expect(staleBeforeShrink.exitCode).toBe(1);
    expect(staleBeforeShrink.stdout).toContain("lint baseline has no stale entries: FAILED");
    expect(staleBeforeShrink.stdout).toContain("format baseline has no stale entries: FAILED");
    expect(staleBeforeShrink.stdout).toContain("module placement: FAILED");
    expect(staleBeforeShrink.stdout).toContain(
      "architecture baseline: src/main/java/com/myapp/legacy/LegacyOne.java (module no longer exists)",
    );

    const shrink = runCli(dir, runner, "baseline", "--shrink");
    expect(shrink.exitCode).toBe(0);
    expect(shrink.stdout).toContain("Removed 4 stale baseline entries:");
    expect(shrink.stdout).toContain(
      "architecture baseline: src/main/java/com/myapp/legacy/LegacyOne.java",
    );

    const afterCheck = runCli(dir, runner, "check");
    expect(afterCheck.exitCode).toBe(0);
    expect(afterCheck.stdout).toContain("All 11 steps passed, 1 skipped.");

    const afterReport = runCli(dir, runner, "baseline", "--report");
    expect(afterReport.exitCode).toBe(0);
    expect(afterReport.stdout).not.toContain("LegacyOne.java");
    expect(afterReport.stdout).toContain("src/main/java/com/myapp/legacy/LegacyTwo.java (2)");
    expect(afterReport.stdout).toMatch(
      /format: 0\n {2}lint: 1\n {2}types: 0\n {2}architecture: 1\n {2}overall: 2/,
    );
  });
});
