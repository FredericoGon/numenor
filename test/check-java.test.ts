import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readJavaKit } from "../src/adapters/kit.ts";
import {
  hasNullMarkedAnnotation,
  parseArchUnitFailures,
  parseCompilerDiagnostics,
} from "../src/core/languages/java/check.ts";
import {
  insertMarkedProfile,
  pomProfileMatches,
  renderPomProfile,
} from "../src/core/languages/java/pom-text.ts";
import type { ProcessRunner, RunResult } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";

interface CapturedTool {
  readonly command: string;
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

interface JavaCaptured {
  readonly spotless: {
    readonly pass: CapturedTool;
    readonly failTwoFiles: CapturedTool;
    readonly failTruncated32Files: CapturedTool;
  };
  readonly compile: {
    readonly pass: CapturedTool;
    readonly failWarningsMode: CapturedTool;
    readonly failRepeatedErrorProne: CapturedTool;
  };
  readonly checkstyle: {
    readonly pass: CapturedTool;
    readonly fail: CapturedTool;
  };
  readonly archunit: {
    readonly pass: CapturedTool;
    readonly passJunit6: CapturedTool;
    readonly failCoreUsesFile: CapturedTool;
    readonly failCoreUsesAdapter: CapturedTool;
    readonly passFreshAdoption: CapturedTool;
  };
  readonly tests: {
    readonly pass: CapturedTool;
    readonly passJunit6: CapturedTool;
    readonly withProjectArchTest: CapturedTool;
  };
  readonly dependencyTree: {
    readonly boot3: CapturedTool;
    readonly boot4: CapturedTool;
  };
  readonly mvnw: CapturedTool;
}

const repoRoot = new URL("..", import.meta.url).pathname;
const CAPTURED = JSON.parse(
  readFileSync(join(repoRoot, "test/fixtures/java/captured/java-tools.json"), "utf8"),
) as JavaCaptured;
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

interface ReplayOverrides {
  readonly spotless?: RunResult;
  readonly compile?: RunResult;
  readonly checkstyle?: RunResult;
  readonly archunit?: RunResult;
  readonly tests?: RunResult;
  readonly onCall?: (command: string, args: readonly string[], cwd: string) => void;
}

function fillProject(result: RunResult, cwd: string): RunResult {
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.replaceAll("<project>", cwd),
    stderr: result.stderr.replaceAll("<project>", cwd),
  };
}

function replay(overrides: ReplayOverrides = {}, calls: string[] = []): ProcessRunner {
  return {
    run(command, args, cwd) {
      calls.push(`${command} ${args.join(" ")}`);
      overrides.onCall?.(command, args, cwd);
      if (args.includes("--version")) {
        return { exitCode: 0, stdout: MVN_VERSION_21, stderr: "" };
      }
      if (args.includes("dependency:tree")) {
        return fillProject(CAPTURED.dependencyTree.boot3, cwd);
      }
      if (args.includes("spotless:apply")) {
        return fillProject(overrides.spotless ?? CAPTURED.spotless.pass, cwd);
      }
      if (args.includes("test-compile")) {
        return fillProject(overrides.compile ?? CAPTURED.compile.pass, cwd);
      }
      if (args.includes("checkstyle:check")) {
        return fillProject(overrides.checkstyle ?? CAPTURED.checkstyle.pass, cwd);
      }
      if (args.includes("-Dgroups=numenor-architecture")) {
        return fillProject(overrides.archunit ?? CAPTURED.archunit.pass, cwd);
      }
      if (args.includes("-DexcludedGroups=numenor-architecture")) {
        return fillProject(overrides.tests ?? CAPTURED.tests.pass, cwd);
      }
      return { exitCode: 0, stdout: "", stderr: "" };
    },
  };
}

function adopted(extra: Record<string, string> = {}, subfolder?: string): string {
  const dir = mkdtempSync(join(tmpdir(), "numenor-check-java-"));
  temps.push(dir);
  sh(dir, "git", "init", "-q", "-b", "main");
  sh(dir, "git", "config", "user.email", "t@example.com");
  sh(dir, "git", "config", "user.name", "t");
  const prefix = subfolder === undefined ? "" : `${subfolder}/`;
  const files: Record<string, string> = {
    [`${prefix}pom.xml`]: SIMPLE_POM,
    [`${prefix}src/main/java/com/myapp/App.java`]: "package com.myapp;\n\npublic class App {}\n",
  };
  for (const [path, text] of Object.entries(extra)) files[`${prefix}${path}`] = text;
  write(dir, files);
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", "start");
  const projectDir = subfolder === undefined ? dir : join(dir, subfolder);
  const init = main(["init", "--java", "--pattern", "hexagonal", "--package", "com.myapp"], {
    version: "0.4.0",
    cwd: projectDir,
    ports: { runner: replay() },
  });
  expect(init.exitCode).toBe(0);
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", "adopt");
  return projectDir;
}

function runCheck(dir: string, overrides: ReplayOverrides = {}, calls: string[] = []) {
  return main(["check"], {
    version: "0.4.0",
    cwd: dir,
    ports: { runner: replay(overrides, calls) },
  });
}

describe("Java check parsers and integrity helpers", () => {
  it("parses Error Prone and NullAway diagnostics with and without a column, ignoring plain javac warnings", () => {
    const parsed = parseCompilerDiagnostics(CAPTURED.compile.failWarningsMode.stdout);
    expect(parsed).toEqual([
      {
        file: "<project>/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java",
        line: 16,
        column: 23,
        check: "InvalidPatternSyntax",
        message:
          "Invalid syntax used for a regular expression: Unclosed character class near index 8",
      },
      {
        file: "<project>/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java",
        line: 28,
        column: 23,
        check: "ArrayEquals",
        message: "Reference equality used to compare arrays",
      },
      {
        file: "<project>/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java",
        line: 37,
        column: 8,
        check: "NullAway",
        message: "returning @Nullable expression from method with @NonNull return type",
      },
      {
        file: "<project>/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java",
        line: 47,
        column: 20,
        check: "NullAway",
        message: "dereferenced expression 'maybe' is @Nullable",
      },
      {
        file: "<project>/src/main/java/com/myapp/core/WarnIssues.java",
        line: 22,
        column: 18,
        check: "MissingOverride",
        message: "toString overrides method in Object; expected @Override",
      },
    ]);

    const mixed = [
      "[WARNING] Unable to autodetect 'javac' path, using 'javac' from the environment.",
      "[WARNING] /proj/src/main/java/com/myapp/core/Old.java:[10,5] [deprecation] old() is deprecated",
      "[WARNING] /proj/src/main/java/com/myapp/core/Old.java:[11,5] [unchecked] unchecked cast",
      "[WARNING] /proj/src/main/java/com/myapp/core/NoCol.java:[14] [MissingOverride] missing override",
      "[WARNING] /proj/src/main/java/com/myapp/core/NoColNull.java:[27] [NullAway] returning @Nullable expression",
    ].join("\n");
    expect(parseCompilerDiagnostics(mixed)).toEqual([
      {
        file: "/proj/src/main/java/com/myapp/core/NoCol.java",
        line: 14,
        check: "MissingOverride",
        message: "missing override",
      },
      {
        file: "/proj/src/main/java/com/myapp/core/NoColNull.java",
        line: 27,
        check: "NullAway",
        message: "returning @Nullable expression",
      },
    ]);
  });

  it("extracts failed ArchUnit rule names from Surefire output without duplicates", () => {
    expect(parseArchUnitFailures(CAPTURED.archunit.failCoreUsesFile.stdout)).toEqual([
      "coreDoesNotDependOnOutsideWorld",
    ]);
    expect(parseArchUnitFailures(CAPTURED.archunit.failCoreUsesAdapter.stdout)).toEqual([
      "layersRespectDependencyDirection",
    ]);
  });

  it("pins the profile settings a project's own pom could use to hide findings", () => {
    const profile = renderPomProfile(readJavaKit());
    const plugin = (artifactId: string) =>
      profile.split("<plugin>").find((part) => part.includes(`<artifactId>${artifactId}<`));
    expect(plugin("maven-compiler-plugin")).toContain("<showWarnings>true</showWarnings>");
    expect(plugin("maven-checkstyle-plugin")).toContain("<skip>false</skip>");
    expect(plugin("spotless-maven-plugin")).toContain("<skip>false</skip>");
    expect(profile).toContain("<spotless.check.skip>false</spotless.check.skip>");
    expect(profile).toContain("<spotless.apply.skip>false</spotless.apply.skip>");
  });

  it("checks marked pom.xml profile integrity and rejects edits or duplicate markers", () => {
    const profile = renderPomProfile(readJavaKit());
    const adoptedPom = insertMarkedProfile(SIMPLE_POM, profile);
    expect(pomProfileMatches(adoptedPom, profile)).toBe(true);
    const tabCrlfPom = insertMarkedProfile(
      SIMPLE_POM.replaceAll("    ", "\t").replaceAll("\n", "\r\n"),
      profile,
    );
    expect(pomProfileMatches(tabCrlfPom, profile)).toBe(true);
    expect(
      pomProfileMatches(
        adoptedPom.replace("<version>14.5.0</version>", "<version>14.0.0</version>"),
        profile,
      ),
    ).toBe(false);
    expect(pomProfileMatches(SIMPLE_POM, profile)).toBe(false);
    expect(pomProfileMatches(`${adoptedPom}<!-- numenor:start -->\n`, profile)).toBe(false);
  });

  it("recognizes valid @NullMarked package-info.java and rejects commented or unmarked ones", () => {
    expect(
      hasNullMarkedAnnotation(
        "@NullMarked\npackage com.myapp.core;\n\nimport org.jspecify.annotations.NullMarked;\n",
      ),
    ).toBe(true);
    expect(
      hasNullMarkedAnnotation(
        "/** Core package. */\n@NullMarked\npackage com.myapp.core;\n\nimport org.jspecify.annotations.*;\n",
      ),
    ).toBe(true);
    expect(
      hasNullMarkedAnnotation("@org.jspecify.annotations.NullMarked\npackage com.myapp.core;\n"),
    ).toBe(true);
    expect(
      hasNullMarkedAnnotation(
        '@Doc("Do not use @NullUnmarked here")\n@NullMarked\npackage com.myapp.core;\n\nimport org.jspecify.annotations.NullMarked;\n',
      ),
    ).toBe(true);
    expect(
      hasNullMarkedAnnotation(
        '@Doc("""\npackage com.other;\n@NullUnmarked\n""")\n@NullMarked\npackage com.myapp.core;\n\nimport org.jspecify.annotations.NullMarked;\n',
      ),
    ).toBe(true);
    expect(
      hasNullMarkedAnnotation(
        '@Doc("@NullMarked")\npackage com.myapp.core;\n\nimport org.jspecify.annotations.NullMarked;\n',
      ),
    ).toBe(false);
    expect(hasNullMarkedAnnotation("package com.myapp.core;\n")).toBe(false);
    expect(
      hasNullMarkedAnnotation(
        "// @NullMarked\npackage com.myapp.core;\n\nimport org.jspecify.annotations.NullMarked;\n",
      ),
    ).toBe(false);
    expect(
      hasNullMarkedAnnotation(
        "/* @NullMarked */\npackage com.myapp.core;\n\nimport org.jspecify.annotations.NullMarked;\n",
      ),
    ).toBe(false);
    expect(
      hasNullMarkedAnnotation(
        "@NullMarked\npackage com.myapp.core;\n\nimport com.example.NullMarked;\n",
      ),
    ).toBe(false);
    expect(
      hasNullMarkedAnnotation(
        "@NullMarked\n@NullUnmarked\npackage com.myapp.core;\n\nimport org.jspecify.annotations.NullMarked;\nimport org.jspecify.annotations.NullUnmarked;\n",
      ),
    ).toBe(false);
  });
});

function checkLog(dir: string): string {
  return readFileSync(join(dir, "node_modules/.cache/numenor/check.log"), "utf8");
}

describe("numenor check on a Java project (replayed tool output)", () => {
  it("runs the five Maven steps in order and passes every step on a clean adopted project", () => {
    const dir = adopted();
    const calls: string[] = [];

    const result = runCheck(dir, {}, calls);

    expect(result.exitCode).toBe(0);
    expect(calls).toEqual([
      "mvn -B -ntp -Pnumenor spotless:apply",
      "mvn -B -ntp -Pnumenor clean test-compile",
      "mvn -B -ntp -Pnumenor checkstyle:check",
      "mvn -B -ntp -Pnumenor test -Dgroups=numenor-architecture",
      "mvn -B -ntp -Pnumenor test -DexcludedGroups=numenor-architecture",
    ]);
    const log = checkLog(dir);
    expect(log).toContain("$ mvn -B -ntp -Pnumenor spotless:apply");
    expect(log).toContain("$ mvn -B -ntp -Pnumenor clean test-compile");
    expect(log).toContain("$ mvn -B -ntp -Pnumenor checkstyle:check");
    expect(log).toContain("$ mvn -B -ntp -Pnumenor test -Dgroups=numenor-architecture");
    expect(log).toContain("$ mvn -B -ntp -Pnumenor test -DexcludedGroups=numenor-architecture");
    expect(result.stdout).toContain("All 11 steps passed, 1 skipped.");
    expect(result.stdout).toMatch(/passed {3}layer packages are @NullMarked \(\d+\.\d s\)/);
    expect(result.stdout).toMatch(/passed {3}module placement \(\d+\.\d s\)/);
  });

  it("uses ./mvnw when present, including in a repository subfolder", () => {
    const dir = adopted({ mvnw: "#!/bin/sh\n" }, "service");
    const calls: string[] = [];

    const result = runCheck(dir, { spotless: CAPTURED.mvnw }, calls);

    expect(result.exitCode).toBe(0);
    expect(calls).toEqual([
      "./mvnw -B -ntp -Pnumenor spotless:apply",
      "./mvnw -B -ntp -Pnumenor clean test-compile",
      "./mvnw -B -ntp -Pnumenor checkstyle:check",
      "./mvnw -B -ntp -Pnumenor test -Dgroups=numenor-architecture",
      "./mvnw -B -ntp -Pnumenor test -DexcludedGroups=numenor-architecture",
    ]);
  });

  it("fails spotless alone on formatting violations without modifying the project's own files", () => {
    const dir = adopted();
    const before = readFileSync(join(dir, "src/main/java/com/myapp/App.java"), "utf8");
    const result = runCheck(dir, {
      onCall(_command, args, cwd) {
        if (args.includes("spotless:apply")) {
          write(cwd, {
            "src/main/java/com/myapp/App.java": "package com.myapp;\n\npublic class App {\n}\n",
          });
        }
      },
    });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(/FAILED {3}spotless \(/);
    expect(result.stdout).toContain(
      "  spotless (exit code 0: unformatted files not in format baseline)",
    );
    expect(result.stdout).toContain("  src/main/java/com/myapp/App.java");
    expect(result.stdout).toContain("1 of 12 steps failed, 1 skipped.");
    expect(readFileSync(join(dir, "src/main/java/com/myapp/App.java"), "utf8")).toBe(before);
  });

  it("uses Maven's reason when checkstyle:check fails without a report", () => {
    const dir = adopted();
    const result = runCheck(dir, { checkstyle: CAPTURED.checkstyle.fail });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(/FAILED {3}checkstyle:check \(/);
    expect(result.stdout).toContain(
      "  checkstyle:check (exit code 1: Failed to execute goal org.apache.maven.plugins:maven-checkstyle-plugin:3.6.0:check (default-cli) on project myapp: Failed during checkstyle execution: There are 14 errors reported by Checkstyle 14.5.0 with .numenor/checkstyle.xml ruleset.)",
    );
    expect(result.stdout).toContain("1 of 12 steps failed, 1 skipped.");
  });

  it("uses Maven's reason when the Checkstyle report cannot be read", () => {
    const dir = adopted();
    const result = runCheck(dir, {
      checkstyle: CAPTURED.checkstyle.fail,
      onCall(_command, args, cwd) {
        if (args.includes("checkstyle:check")) {
          mkdirSync(join(cwd, "target/checkstyle-result.xml"), { recursive: true });
        }
      },
    });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(
      /^ {2}checkstyle:check \(exit code 1: Failed to execute goal .*There are 14 errors reported by Checkstyle/m,
    );
  });

  it("fails clean test-compile on Error Prone and NullAway diagnostics even when Maven exits 0, with and without column", () => {
    const dir = adopted();

    const capturedWarnings = runCheck(dir, { compile: CAPTURED.compile.failWarningsMode });
    expect(capturedWarnings.exitCode).toBe(1);
    expect(capturedWarnings.stdout).toContain(
      "  clean test-compile (exit code 0: 5 diagnostics (ArrayEquals, InvalidPatternSyntax, MissingOverride, NullAway))",
    );
    expect(capturedWarnings.stdout).toContain("1 of 12 steps failed, 1 skipped.");

    const epWithCol = runCheck(dir, {
      compile: {
        exitCode: 0,
        stdout:
          "[WARNING] <project>/src/main/java/com/myapp/core/A.java:[12,5] [ArrayEquals] msg\n",
        stderr: "",
      },
    });
    expect(epWithCol.exitCode).toBe(1);
    expect(epWithCol.stdout).toContain(
      "  clean test-compile (exit code 0: 1 diagnostic (ArrayEquals))",
    );

    const epNoCol = runCheck(dir, {
      compile: {
        exitCode: 0,
        stdout:
          "[WARNING] <project>/src/main/java/com/myapp/core/A.java:[12] [MissingOverride] msg\n",
        stderr: "",
      },
    });
    expect(epNoCol.exitCode).toBe(1);
    expect(epNoCol.stdout).toContain(
      "  clean test-compile (exit code 0: 1 diagnostic (MissingOverride))",
    );

    const nullAwayWithCol = runCheck(dir, {
      compile: {
        exitCode: 0,
        stdout:
          "[WARNING] <project>/src/main/java/com/myapp/core/A.java:[37,8] [NullAway] returning @Nullable\n",
        stderr: "",
      },
    });
    expect(nullAwayWithCol.exitCode).toBe(1);
    expect(nullAwayWithCol.stdout).toContain(
      "  clean test-compile (exit code 0: 1 diagnostic (NullAway))",
    );

    const nullAwayNoCol = runCheck(dir, {
      compile: {
        exitCode: 0,
        stdout:
          "[WARNING] <project>/src/main/java/com/myapp/core/A.java:[37] [NullAway] dereferenced @Nullable\n",
        stderr: "",
      },
    });
    expect(nullAwayNoCol.exitCode).toBe(1);
    expect(nullAwayNoCol.stdout).toContain(
      "  clean test-compile (exit code 0: 1 diagnostic (NullAway))",
    );
  });

  it("fails archunit alone with the broken rule named", () => {
    const dir = adopted();

    const fileViolation = runCheck(dir, { archunit: CAPTURED.archunit.failCoreUsesFile });
    expect(fileViolation.exitCode).toBe(1);
    expect(fileViolation.stdout).toContain(
      "  archunit (exit code 1: broken — coreDoesNotDependOnOutsideWorld)",
    );
    expect(fileViolation.stdout).toContain("1 of 12 steps failed, 1 skipped.");

    const adapterViolation = runCheck(dir, { archunit: CAPTURED.archunit.failCoreUsesAdapter });
    expect(adapterViolation.exitCode).toBe(1);
    expect(adapterViolation.stdout).toContain(
      "  archunit (exit code 1: broken — layersRespectDependencyDirection)",
    );
    expect(adapterViolation.stdout).toContain("1 of 12 steps failed, 1 skipped.");
  });

  it("fails archunit when Maven exits 0 without the layer rules having run and passed", () => {
    const dir = adopted();
    const unitTestsOnly = CAPTURED.tests.pass.stdout;
    const total = (run: number) =>
      `[INFO] Tests run: ${String(run)}, Failures: 0, Errors: 0, Skipped: 0`;
    const didNotRun: Record<string, string> = {
      "no output": "",
      "tests skipped (skipTests)": "[INFO] Tests are skipped.\n",
      "nothing matched (groups)": `${total(0)}\n`,
      "only the project's tests ran": unitTestsOnly,
      "another class with a similar name": `${total(3)}, Time elapsed: 1 s -- in com.myapp.MyNumenorArchitectureTest\n`,
      "every rule skipped":
        "[WARNING] Tests run: 6, Failures: 0, Errors: 0, Skipped: 6, Time elapsed: 1 s -- in com.myapp.NumenorArchitectureTest\n",
    };
    for (const [name, stdout] of Object.entries(didNotRun)) {
      const result = runCheck(dir, { archunit: { exitCode: 0, stdout, stderr: "" } });
      expect(result.exitCode, name).toBe(1);
      expect(result.stdout, name).toContain(
        "  archunit (exit code 0: the layer rules did not run)",
      );
      expect(result.stdout, name).toContain("skipTests");
      expect(result.stdout, name).toContain("1 of 12 steps failed, 1 skipped.");
    }

    // maven.test.failure.ignore: the rules run and fail, and Maven still exits 0.
    const ignored = runCheck(dir, {
      archunit: { ...CAPTURED.archunit.failCoreUsesFile, exitCode: 0 },
    });
    expect(ignored.exitCode).toBe(1);
    expect(ignored.stdout).toContain(
      "  archunit (exit code 0: broken — coreDoesNotDependOnOutsideWorld)",
    );

    expect(runCheck(dir, { archunit: CAPTURED.archunit.passJunit6 }).exitCode).toBe(0);
  });

  it("runs a project's own ArchUnit test in the project's tests step and fails mvn test alone on test failure", () => {
    const dir = adopted();

    const withProjectArch = runCheck(dir, { tests: CAPTURED.tests.withProjectArchTest });
    expect(withProjectArch.exitCode).toBe(0);
    expect(checkLog(dir)).toContain("Running com.myapp.ProjectArchTest");

    const failingTests = runCheck(dir, {
      tests: { exitCode: 1, stdout: "[ERROR] Tests run: 1, Failures: 1\n", stderr: "" },
    });
    expect(failingTests.exitCode).toBe(1);
    expect(failingTests.stdout).toContain("  mvn test (exit code 1: Tests run: 1, Failures: 1)");
    expect(failingTests.stdout).toContain("1 of 12 steps failed, 1 skipped.");
  });

  it("deletes target/test-classes/<base>/NumenorArchitectureTest.class after the last Maven step, pass or fail", () => {
    const dir = adopted();
    const compiledClass = join(dir, "target/test-classes/com/myapp/NumenorArchitectureTest.class");
    const seenDuringStep: Record<string, boolean> = {};

    const simulateCompile = (_command: string, args: readonly string[], cwd: string) => {
      if (args.includes("test-compile") || args.includes("-DexcludedGroups=numenor-architecture")) {
        write(cwd, { "target/test-classes/com/myapp/NumenorArchitectureTest.class": "bytecode" });
      }
      if (args.includes("-Dgroups=numenor-architecture")) {
        seenDuringStep.archunit = existsSync(compiledClass);
      }
      if (args.includes("-DexcludedGroups=numenor-architecture")) {
        seenDuringStep.tests = existsSync(compiledClass);
      }
    };

    const passing = runCheck(dir, { onCall: simulateCompile });
    expect(passing.exitCode).toBe(0);
    expect(seenDuringStep.archunit).toBe(true);
    expect(seenDuringStep.tests).toBe(true);
    expect(existsSync(compiledClass)).toBe(false);

    const failing = runCheck(dir, {
      archunit: CAPTURED.archunit.failCoreUsesFile,
      tests: { exitCode: 1, stdout: "", stderr: "" },
      onCall: simulateCompile,
    });
    expect(failing.exitCode).toBe(1);
    expect(existsSync(compiledClass)).toBe(false);
  });

  it("fails the integrity step when .numenor/ or the marked pom.xml profile is edited, but allows edits outside the profile", () => {
    const dir = adopted();

    const cleanPom = readFileSync(join(dir, "pom.xml"), "utf8");
    const withExtraDep = cleanPom.replace(
      "</dependencies>",
      "        <!-- project edit outside marked region -->\n    </dependencies>",
    );
    write(dir, { "pom.xml": withExtraDep });
    expect(runCheck(dir).exitCode).toBe(0);

    write(dir, {
      "pom.xml": cleanPom.replace("<version>14.5.0</version>", "<version>14.0.0</version>"),
    });
    const editedPom = runCheck(dir);
    expect(editedPom.exitCode).toBe(1);
    expect(editedPom.stdout).toContain("pom.xml (numenor profile)");
    expect(editedPom.stdout).toContain("1 of 12 steps failed, 1 skipped.");

    write(dir, { "pom.xml": cleanPom, ".numenor/checkstyle.xml": "<module/>\n" });
    const editedKit = runCheck(dir);
    expect(editedKit.exitCode).toBe(1);
    expect(editedKit.stdout).toContain(".numenor/checkstyle.xml");
    expect(editedKit.stdout).toContain("1 of 12 steps failed, 1 skipped.");
  });

  it("fails the @NullMarked step for a new unmarked layer package or a removed @NullMarked", () => {
    const dir = adopted();
    write(dir, {
      "src/main/java/com/myapp/core/sub/Thing.java":
        "package com.myapp.core.sub;\n\npublic class Thing {}\n",
    });

    const unmarked = runCheck(dir);
    expect(unmarked.exitCode).toBe(1);
    expect(unmarked.stdout).toContain("layer packages are @NullMarked: FAILED");
    expect(unmarked.stdout).toContain("  src/main/java/com/myapp/core/sub");
    expect(unmarked.stdout).toContain("1 of 12 steps failed, 1 skipped.");

    write(dir, {
      "src/main/java/com/myapp/core/sub/package-info.java":
        "@NullMarked\npackage com.myapp.core.sub;\n\nimport org.jspecify.annotations.NullMarked;\n",
      "src/main/java/com/myapp/core/nested/deep/Leaf.java":
        "package com.myapp.core.nested.deep;\n\npublic class Leaf {}\n",
      "src/main/java/com/myapp/core/nested/deep/package-info.java":
        "@org.jspecify.annotations.NullMarked\npackage com.myapp.core.nested.deep;\n",
    });
    expect(runCheck(dir).exitCode).toBe(0);

    write(dir, {
      "src/main/java/com/myapp/core/package-info.java": "package com.myapp.core;\n",
    });
    const removed = runCheck(dir);
    expect(removed.exitCode).toBe(1);
    expect(removed.stdout).toContain("  src/main/java/com/myapp/core");
    expect(removed.stdout).toContain("1 of 12 steps failed, 1 skipped.");
  });

  it("fails module placement for a new .java file outside the layers and for a deleted legacy file", () => {
    const dir = adopted();
    write(dir, {
      "src/main/java/com/myapp/Extra.java": "package com.myapp;\n\npublic class Extra {}\n",
    });

    const unlisted = runCheck(dir);
    expect(unlisted.exitCode).toBe(1);
    expect(unlisted.stdout).toContain(
      "New files outside src/main/java/com/myapp/{core,adapters,entrypoints}:",
    );
    expect(unlisted.stdout).toContain("  src/main/java/com/myapp/Extra.java");
    expect(unlisted.stdout).toContain("1 of 12 steps failed, 1 skipped.");

    rmSync(join(dir, "src/main/java/com/myapp/Extra.java"));
    rmSync(join(dir, "src/main/java/com/myapp/App.java"));

    const stale = runCheck(dir);
    expect(stale.exitCode).toBe(1);
    expect(stale.stdout).toContain("These legacy modules no longer exist:");
    expect(stale.stdout).toContain("src/main/java/com/myapp/App.java");
    expect(stale.stdout).toContain("1 of 12 steps failed, 1 skipped.");
  });

  it("isolates a failing Maven tool to its own baseline step and logs no commands under Java baseline steps", () => {
    const dir = adopted();
    write(dir, {
      ".numenor-baseline/format.json": `${JSON.stringify({ files: ["src/main/java/com/myapp/App.java"] }, null, 2)}\n`,
      ".numenor-baseline/lint.json": `${JSON.stringify({ files: { "src/main/java/com/myapp/App.java": { "errorprone:ArrayEquals": 1 } } }, null, 2)}\n`,
    });

    // Case 1: spotless fails; format baseline is unknown, lint baseline reports its stale entry, type baseline passes.
    const calls: string[] = [];
    let now = 0;
    const spotlessFailed = main(["check"], {
      version: "0.4.0",
      cwd: dir,
      ports: {
        runner: replay(
          { spotless: { exitCode: 1, stdout: "", stderr: "spotless crashed\n" } },
          calls,
        ),
        clock: { now: () => (now += 100) },
      },
    });

    expect(spotlessFailed.exitCode).toBe(1);
    expect(calls).toEqual([
      "mvn -B -ntp -Pnumenor spotless:apply",
      "mvn -B -ntp -Pnumenor clean test-compile",
      "mvn -B -ntp -Pnumenor checkstyle:check",
      "mvn -B -ntp -Pnumenor test -Dgroups=numenor-architecture",
      "mvn -B -ntp -Pnumenor test -DexcludedGroups=numenor-architecture",
    ]);
    expect(spotlessFailed.stdout).toContain(
      "FAILED   lint baseline has no stale entries (0.1 s)\n",
    );
    expect(spotlessFailed.stdout).toContain(
      "lint baseline: src/main/java/com/myapp/App.java errorprone:ArrayEquals (no violation)",
    );
    expect(spotlessFailed.stdout).toContain("numenor baseline --shrink");
    expect(spotlessFailed.stdout).toContain(
      "FAILED   format baseline has no stale entries (0.1 s)\n",
    );
    expect(spotlessFailed.stdout).toContain(
      "format baseline has no stale entries: could not be measured: spotless did not complete",
    );
    expect(spotlessFailed.stdout).toContain(
      "passed   type baseline has no stale entries (0.1 s)\n",
    );
    expect(spotlessFailed.stdout).toContain("  lint baseline has no stale entries (1 stale)");
    expect(spotlessFailed.stdout).toContain(
      "  format baseline has no stale entries (could not be measured)",
    );
    expect(spotlessFailed.stdout).toContain("3 of 12 steps failed, 1 skipped.");

    const log = checkLog(dir);
    const nullMarkedDone = log.indexOf("passed   layer packages are @NullMarked");
    const typeDone = log.indexOf("passed   type baseline has no stale entries");
    // Java baseline steps reuse earlier Maven runs, so none of them log a command.
    expect(log.slice(nullMarkedDone, typeDone)).not.toContain("$ ");

    // Case 2: compile fails; lint baseline is unknown, format baseline reports its stale entry, type baseline passes.
    const compileFailed = runCheck(dir, {
      compile: { exitCode: 1, stdout: "", stderr: "compilation failed\n" },
    });
    expect(compileFailed.exitCode).toBe(1);
    expect(compileFailed.stdout).toContain(
      "  lint baseline has no stale entries (could not be measured)",
    );
    expect(compileFailed.stdout).toContain("  format baseline has no stale entries (1 stale)");
    expect(compileFailed.stdout).toContain(
      "format baseline: src/main/java/com/myapp/App.java (already formatted)",
    );
    expect(compileFailed.stdout).toMatch(/passed {3}type baseline has no stale entries \(/);
    expect(compileFailed.stdout).toContain("3 of 12 steps failed, 1 skipped.");
  });

  describe("failing compile, Checkstyle and format output with baselines", () => {
    const ALL_CHECKSTYLE_VIOLATIONS: Record<string, Record<string, number>> = {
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
    };

    function runTimedCheck(
      dir: string,
      overrides: ReplayOverrides = {},
      lintBaseline?: Record<string, Record<string, number>>,
    ) {
      if (lintBaseline !== undefined) {
        write(dir, {
          ".numenor-baseline/lint.json": `${JSON.stringify({ files: lintBaseline }, null, 2)}\n`,
        });
      }
      return main(["check"], {
        version: "0.4.0",
        cwd: dir,
        ports: { runner: replay(overrides), clock: { now: () => 0 } },
      });
    }

    function checkstyleViolationsOverrides(): ReplayOverrides {
      return {
        checkstyle: CAPTURED.checkstyle.fail,
        onCall(_command, args, cwd) {
          if (args.includes("checkstyle:check")) {
            write(cwd, {
              "target/checkstyle-result.xml": CHECKSTYLE_VIOLATIONS_XML.replaceAll(
                "<project>",
                cwd,
              ),
            });
          }
        },
      };
    }

    it("prints only the uncovered Error Prone diagnostic with its continuation lines when others are covered", () => {
      const dir = adopted();
      const result = runTimedCheck(
        dir,
        { compile: CAPTURED.compile.failRepeatedErrorProne },
        {
          "src/main/java/com/myapp/core/ErrorProneAndNullIssues.java": {
            "errorprone:ArrayEquals": 2,
          },
          "src/main/java/com/myapp/core/WarnIssues.java": {
            "errorprone:MissingOverride": 1,
          },
        },
      );

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toContain(
        [
          "FAILED   clean test-compile (0.0 s)",
          "clean test-compile: Error Prone diagnostics not covered by the lint baseline:",
          `[WARNING] ${dir}/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:[15,23] [InvalidPatternSyntax] Invalid syntax used for a regular expression: Unclosed character class near index 8`,
          "  [unclosed",
          "          ^",
          "    (see https://errorprone.info/bugpattern/InvalidPatternSyntax)",
          "passed   checkstyle:check (0.0 s)",
        ].join("\n"),
      );
      expect(result.stdout).not.toContain("[ArrayEquals]");
      expect(result.stdout).not.toContain("[MissingOverride]");
      expect(result.stdout).not.toContain("WarnIssues.java");
      expect(checkLog(dir)).toContain(
        CAPTURED.compile.failRepeatedErrorProne.stdout.replaceAll("<project>", dir),
      );
    });

    it("prints every occurrence of an Error Prone check in one file that exceeds the baseline", () => {
      const dir = adopted();
      const result = runTimedCheck(
        dir,
        { compile: CAPTURED.compile.failRepeatedErrorProne },
        {
          "src/main/java/com/myapp/core/ErrorProneAndNullIssues.java": {
            "errorprone:InvalidPatternSyntax": 1,
            "errorprone:ArrayEquals": 1,
          },
          "src/main/java/com/myapp/core/WarnIssues.java": {
            "errorprone:MissingOverride": 1,
          },
        },
      );

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toContain(
        [
          "FAILED   clean test-compile (0.0 s)",
          "clean test-compile: Error Prone diagnostics not covered by the lint baseline:",
          `[WARNING] ${dir}/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:[27,20] [ArrayEquals] Reference equality used to compare arrays`,
          "    (see https://errorprone.info/bugpattern/ArrayEquals)",
          "  Did you mean 'if (Arrays.equals(a, b)) {'?",
          `[WARNING] ${dir}/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:[30,23] [ArrayEquals] Reference equality used to compare arrays`,
          "    (see https://errorprone.info/bugpattern/ArrayEquals)",
          "  Did you mean 'return Arrays.equals(b, a);'?",
          "passed   checkstyle:check (0.0 s)",
        ].join("\n"),
      );
      expect(result.stdout).not.toContain("[InvalidPatternSyntax]");
      expect(result.stdout).not.toContain("[MissingOverride]");
      expect(checkLog(dir)).toContain(
        CAPTURED.compile.failRepeatedErrorProne.stdout.replaceAll("<project>", dir),
      );
    });

    it("prints every NullAway finding, both alone and alongside uncovered Error Prone diagnostics", () => {
      const dir = adopted();
      const nullAwayOnly = runTimedCheck(
        dir,
        { compile: CAPTURED.compile.failWarningsMode },
        {
          "src/main/java/com/myapp/core/ErrorProneAndNullIssues.java": {
            "errorprone:InvalidPatternSyntax": 1,
            "errorprone:ArrayEquals": 1,
          },
          "src/main/java/com/myapp/core/WarnIssues.java": {
            "errorprone:MissingOverride": 1,
          },
        },
      );

      expect(nullAwayOnly.exitCode).toBe(1);
      expect(nullAwayOnly.stdout).toContain(
        [
          "FAILED   clean test-compile (0.0 s)",
          "clean test-compile: 2 [NullAway] diagnostics found (never baselined):",
          `[WARNING] ${dir}/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:[37,8] [NullAway] returning @Nullable expression from method with @NonNull return type`,
          "    (see http://t.uber.com/nullaway )",
          `[WARNING] ${dir}/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:[47,20] [NullAway] dereferenced expression 'maybe' is @Nullable`,
          "    (see http://t.uber.com/nullaway )",
          "passed   checkstyle:check (0.0 s)",
        ].join("\n"),
      );
      expect(nullAwayOnly.stdout).not.toContain("[InvalidPatternSyntax]");
      expect(nullAwayOnly.stdout).not.toContain("[ArrayEquals]");
      expect(nullAwayOnly.stdout).not.toContain("[MissingOverride]");

      const withUncoveredEp = runTimedCheck(
        dir,
        { compile: CAPTURED.compile.failWarningsMode },
        {
          "src/main/java/com/myapp/core/ErrorProneAndNullIssues.java": {
            "errorprone:InvalidPatternSyntax": 1,
            "errorprone:ArrayEquals": 1,
          },
        },
      );

      expect(withUncoveredEp.exitCode).toBe(1);
      expect(withUncoveredEp.stdout).toContain(
        [
          "FAILED   clean test-compile (0.0 s)",
          "clean test-compile: 2 [NullAway] diagnostics found (never baselined):",
          "clean test-compile: Error Prone diagnostics not covered by the lint baseline:",
          `[WARNING] ${dir}/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:[37,8] [NullAway] returning @Nullable expression from method with @NonNull return type`,
          "    (see http://t.uber.com/nullaway )",
          `[WARNING] ${dir}/src/main/java/com/myapp/core/ErrorProneAndNullIssues.java:[47,20] [NullAway] dereferenced expression 'maybe' is @Nullable`,
          "    (see http://t.uber.com/nullaway )",
          `[WARNING] ${dir}/src/main/java/com/myapp/core/WarnIssues.java:[22,18] [MissingOverride] toString overrides method in Object; expected @Override`,
          "    (see https://errorprone.info/bugpattern/MissingOverride)",
          "  Did you mean '@Override public String toString() {'?",
          "passed   checkstyle:check (0.0 s)",
        ].join("\n"),
      );
      expect(withUncoveredEp.stdout).not.toContain("[InvalidPatternSyntax]");
      expect(withUncoveredEp.stdout).not.toContain("[ArrayEquals]");
    });

    it("prints only the uncovered Checkstyle violation when others in the same and other files are covered", () => {
      const dir = adopted();
      const baseline = structuredClone(ALL_CHECKSTYLE_VIOLATIONS);
      const legacy = baseline["src/main/java/com/myapp/legacy/checkstyle_violations.java"];
      if (legacy === undefined) throw new Error("missing baseline entry");
      delete legacy["checkstyle:MethodLength"];

      const result = runTimedCheck(dir, checkstyleViolationsOverrides(), baseline);

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toContain(
        [
          "FAILED   checkstyle:check (0.0 s)",
          "checkstyle:check: violations not covered by the lint baseline:",
          `[ERROR] ${dir}/src/main/java/com/myapp/legacy/checkstyle_violations.java:27:5: Method tooLongMethod length is 89 lines (max allowed is 80). [MethodLength]`,
          "passed   archunit (0.0 s)",
        ].join("\n"),
      );
      expect(result.stdout).not.toContain("[MissingJavadocType]");
      expect(result.stdout).not.toContain("[MissingJavadocMethod]");
      expect(result.stdout).not.toContain("WarnIssues.java");
      expect(result.stdout).toContain(
        "  checkstyle:check (exit code 1: 1 violation (MethodLength))",
      );
      expect(result.stdout).not.toContain("There are 14 errors");
      expect(checkLog(dir)).toContain(CAPTURED.checkstyle.fail.stdout.replaceAll("<project>", dir));
    });

    it("prints every occurrence of a Checkstyle rule in one file that exceeds the baseline", () => {
      const dir = adopted();
      const baseline = structuredClone(ALL_CHECKSTYLE_VIOLATIONS);
      const legacy = baseline["src/main/java/com/myapp/legacy/checkstyle_violations.java"];
      if (legacy === undefined) throw new Error("missing baseline entry");
      legacy["checkstyle:MissingJavadocMethod"] = 1;

      const result = runTimedCheck(dir, checkstyleViolationsOverrides(), baseline);

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toContain(
        [
          "FAILED   checkstyle:check (0.0 s)",
          "checkstyle:check: violations not covered by the lint baseline:",
          `[ERROR] ${dir}/src/main/java/com/myapp/legacy/checkstyle_violations.java:8:5: Missing a Javadoc comment for 'Bad_Method'. [MissingJavadocMethod]`,
          `[ERROR] ${dir}/src/main/java/com/myapp/legacy/checkstyle_violations.java:27:5: Missing a Javadoc comment for 'tooLongMethod'. [MissingJavadocMethod]`,
          "passed   archunit (0.0 s)",
        ].join("\n"),
      );
      expect(result.stdout).not.toContain("[MethodLength]");
      expect(result.stdout).not.toContain("WarnIssues.java");
      expect(result.stdout).not.toContain("BadFormatOne.java");
      expect(result.stdout).toContain(
        "  checkstyle:check (exit code 1: 1 violation (MissingJavadocMethod))",
      );
      expect(checkLog(dir)).toContain(CAPTURED.checkstyle.fail.stdout.replaceAll("<project>", dir));

      delete legacy["checkstyle:MissingJavadocMethod"];
      const bothUncovered = runTimedCheck(dir, checkstyleViolationsOverrides(), baseline);
      expect(bothUncovered.exitCode).toBe(1);
      expect(bothUncovered.stdout).toContain(
        "  checkstyle:check (exit code 1: 2 violations (MissingJavadocMethod))",
      );
    });

    it("prints the heading and full tool output for failing compile and Checkstyle steps when the check log cannot be written", () => {
      const dir = adopted();
      rmSync(join(dir, "node_modules/.cache/numenor"), { recursive: true, force: true });
      write(dir, { "node_modules/.cache/numenor": "not a directory\n" });

      const compileResult = runTimedCheck(
        dir,
        { compile: CAPTURED.compile.failRepeatedErrorProne },
        {
          "src/main/java/com/myapp/core/ErrorProneAndNullIssues.java": {
            "errorprone:ArrayEquals": 2,
          },
          "src/main/java/com/myapp/core/WarnIssues.java": {
            "errorprone:MissingOverride": 1,
          },
        },
      );

      expect(compileResult.exitCode).toBe(1);
      expect(compileResult.stdout).toContain(
        [
          "FAILED   clean test-compile (0.0 s)",
          "clean test-compile: Error Prone diagnostics not covered by the lint baseline:",
          CAPTURED.compile.failRepeatedErrorProne.stdout.replaceAll("<project>", dir).trimEnd(),
          "passed   checkstyle:check (0.0 s)",
        ].join("\n"),
      );
      expect(compileResult.stdout).not.toContain("Full output:");
      expect(compileResult.stderr).toMatch(
        /^numenor check: could not write the check log \(.+\); failing steps are printed in full\.\n$/,
      );

      const baseline = structuredClone(ALL_CHECKSTYLE_VIOLATIONS);
      const legacy = baseline["src/main/java/com/myapp/legacy/checkstyle_violations.java"];
      if (legacy === undefined) throw new Error("missing baseline entry");
      delete legacy["checkstyle:MethodLength"];

      const checkstyleResult = runTimedCheck(dir, checkstyleViolationsOverrides(), baseline);

      expect(checkstyleResult.exitCode).toBe(1);
      expect(checkstyleResult.stdout).toContain(
        [
          "FAILED   checkstyle:check (0.0 s)",
          "checkstyle:check: violations not covered by the lint baseline:",
          CAPTURED.checkstyle.fail.stdout.replaceAll("<project>", dir).trimEnd(),
          "passed   archunit (0.0 s)",
        ].join("\n"),
      );
      expect(checkstyleResult.stdout).not.toContain("Full output:");
      expect(checkstyleResult.stderr).toMatch(
        /^numenor check: could not write the check log \(.+\); failing steps are printed in full\.\n$/,
      );
    });

    it("lists uncovered format files without printing Spotless output, while logging it", () => {
      const dir = adopted();
      const result = runTimedCheck(dir, {
        onCall(_command, args, cwd) {
          if (args.includes("spotless:apply")) {
            write(cwd, {
              "src/main/java/com/myapp/App.java": "package com.myapp;\n\npublic class App {\n}\n",
            });
          }
        },
      });

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toContain(
        [
          "FAILED   spotless (0.0 s)",
          "spotless: unformatted files not in the format baseline:",
          "  src/main/java/com/myapp/App.java",
          "Run `mvn -Pnumenor spotless:apply` to format them.",
          "passed   clean test-compile (0.0 s)",
        ].join("\n"),
      );
      expect(result.stdout).not.toContain("Spotless.Java");
      expect(result.stdout).not.toContain("[INFO] Scanning for projects...");
      expect(checkLog(dir)).toContain(CAPTURED.spotless.pass.stdout);
    });

    it("prints the last 100 lines when compile or Checkstyle fails without uncovered violations", () => {
      const dir = adopted();
      const lines = Array.from({ length: 105 }, (_, i) => `crash line ${String(i + 1)}`);
      const crash: RunResult = { exitCode: 1, stdout: "", stderr: `${lines.join("\n")}\n` };

      const compileCrash = runTimedCheck(dir, { compile: crash });
      expect(compileCrash.exitCode).toBe(1);
      expect(compileCrash.stdout).toContain(
        [
          "FAILED   clean test-compile (0.0 s)",
          "(5 earlier lines left out; the check log has them all)",
          ...lines.slice(5),
          "passed   checkstyle:check (0.0 s)",
        ].join("\n"),
      );
      expect(compileCrash.stdout).not.toContain("\ncrash line 5\n");
      expect(compileCrash.stdout).not.toContain("Error Prone diagnostics not covered");
      expect(checkLog(dir)).toContain(`${lines.join("\n")}\n`);

      const checkstyleCrash = runTimedCheck(dir, { checkstyle: crash });
      expect(checkstyleCrash.exitCode).toBe(1);
      expect(checkstyleCrash.stdout).toContain(
        [
          "FAILED   checkstyle:check (0.0 s)",
          "(5 earlier lines left out; the check log has them all)",
          ...lines.slice(5),
          "passed   archunit (0.0 s)",
        ].join("\n"),
      );
      expect(checkstyleCrash.stdout).not.toContain("\ncrash line 5\n");
      expect(checkstyleCrash.stdout).not.toContain("violations not covered");
      expect(checkstyleCrash.stdout).toContain("  checkstyle:check (exit code 1: crash line 105)");
      expect(checkLog(dir)).toContain(`${lines.join("\n")}\n`);
    });
  });
});
