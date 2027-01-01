import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  checkStepOutput,
  failureDetail,
  failureSummaryLine,
  isMavenTool,
} from "../src/core/failure-detail.ts";
import { findStale } from "../src/core/languages/python/ratchet.ts";
import { LANGUAGES } from "../src/core/languages/registry.ts";
import { findStaleTypescript } from "../src/core/languages/typescript/baselines.ts";
import type { FileSystem, Git, Ports, ProcessRunner, RunResult } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";

const repoRoot = new URL("..", import.meta.url).pathname;

interface JavaCaptured {
  readonly spotless: { readonly pass: RunResult; readonly failTwoFiles: RunResult };
  readonly compile: { readonly pass: RunResult };
  readonly checkstyle: { readonly pass: RunResult; readonly fail: RunResult };
  readonly archunit: { readonly pass: RunResult };
  readonly tests: { readonly pass: RunResult };
  readonly dependencyTree: { readonly boot3: RunResult };
}

const CAPTURED_JAVA = JSON.parse(
  readFileSync(join(repoRoot, "test/fixtures/java/captured/java-tools.json"), "utf8"),
) as JavaCaptured;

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

/**
 * Real output captured from `JAVA_TOOL_OPTIONS=-Dfile.encoding=UTF-8 mvn -B -ntp -o
 * com.diffplug.spotless:spotless-maven-plugin:3.12.0:apply` on Maven 3.10.0 / OpenJDK 21.
 */
const REAL_MAVEN_PLUGIN_FAILURE: RunResult = {
  exitCode: 1,
  stdout: [
    "[INFO] Scanning for projects...",
    "[WARNING] The POM for com.diffplug.spotless:spotless-maven-plugin:jar:3.12.0 is missing, no dependency information available",
    "[INFO] ------------------------------------------------------------------------",
    "[ERROR] BUILD FAILURE",
    "[INFO] ------------------------------------------------------------------------",
    "[INFO] Total time:  0.133 s",
    "[INFO] Finished at: 2026-12-18T19:33:45Z",
    "[INFO] ------------------------------------------------------------------------",
    "[ERROR] Plugin com.diffplug.spotless:spotless-maven-plugin:3.12.0 or one of its dependencies could not be resolved:",
    "[ERROR] \tCannot access central (https://repo.maven.apache.org/maven2) in offline mode and the artifact com.diffplug.spotless:spotless-maven-plugin:jar:3.12.0 has not been downloaded from it before.",
    "[ERROR] -> [Help 1]",
    "[ERROR] ",
    "[ERROR] To see the full stack trace of the errors, re-run Maven with the -e switch.",
    "[ERROR] Re-run Maven using the -X switch to enable full debug logging.",
    "[ERROR] ",
    "[ERROR] For more information about the errors and possible solutions, please read the following articles:",
    "[ERROR] [Help 1] http://cwiki.apache.org/confluence/display/MAVEN/PluginResolutionException",
    "",
  ].join("\n"),
  stderr: "Picked up JAVA_TOOL_OPTIONS: -Dfile.encoding=UTF-8\n",
};

/**
 * Real output captured from `JAVA_TOOL_OPTIONS=-Dfile.encoding=UTF-8 mvn -B -ntp -o
 * dependency:tree -Dincludes=org.junit.jupiter:*,org.jspecify:*` on boot3-clean.
 */
const REAL_MAVEN_POM_FAILURE: RunResult = {
  exitCode: 1,
  stdout: [
    "[INFO] Scanning for projects...",
    "[ERROR] [ERROR] Some problems were encountered while processing the POMs:",
    "[FATAL] Non-resolvable parent POM for com.myapp:myapp:0.1.0-SNAPSHOT: Cannot access central (https://repo.maven.apache.org/maven2) in offline mode @ line 7, column 13",
    " @ ",
    "[ERROR] The build could not read 1 project -> [Help 1]",
    "[ERROR]   ",
    "[ERROR]   The project com.myapp:myapp:0.1.0-SNAPSHOT (<project>/pom.xml) has 1 error",
    "[ERROR]     Non-resolvable parent POM for com.myapp:myapp:0.1.0-SNAPSHOT: Cannot access central (https://repo.maven.apache.org/maven2) in offline mode -> [Help 2]",
    "[ERROR] ",
    "[ERROR] To see the full stack trace of the errors, re-run Maven with the -e switch.",
    "[ERROR] Re-run Maven using the -X switch to enable full debug logging.",
    "[ERROR] ",
    "[ERROR] For more information about the errors and possible solutions, please read the following articles:",
    "[ERROR] [Help 1] http://cwiki.apache.org/confluence/display/MAVEN/ProjectBuildingException",
    "[ERROR] [Help 2] http://cwiki.apache.org/confluence/display/MAVEN/UnresolvableModelException",
    "",
  ].join("\n"),
  stderr: "Picked up JAVA_TOOL_OPTIONS: -Dfile.encoding=UTF-8\n",
};

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function sh(cwd: string, command: string, ...args: string[]): void {
  const run = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`${command} ${args.join(" ")}: ${run.stderr}`);
}

function makeJavaRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "numenor-failure-detail-"));
  temps.push(dir);
  sh(dir, "git", "init", "-q", "-b", "main");
  sh(dir, "git", "config", "user.email", "t@example.com");
  sh(dir, "git", "config", "user.name", "t");
  const files: Record<string, string> = {
    "pom.xml": SIMPLE_POM,
    "src/main/java/com/myapp/App.java": "package com.myapp;\n\npublic class App {}\n",
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", "start");
  return dir;
}

function javaRunner(overrides: {
  readonly dependencyTree?: RunResult;
  readonly spotless?: RunResult;
  readonly compile?: RunResult;
  readonly checkstyle?: RunResult;
  readonly archunit?: RunResult;
  readonly tests?: RunResult;
}): ProcessRunner {
  return {
    run(_command, args, cwd) {
      const fill = (result: RunResult): RunResult => ({
        exitCode: result.exitCode,
        stdout: result.stdout.replaceAll("<project>", cwd),
        stderr: result.stderr.replaceAll("<project>", cwd),
      });
      if (args.includes("--version")) return { exitCode: 0, stdout: MVN_VERSION_21, stderr: "" };
      if (args.includes("dependency:tree")) {
        return fill(overrides.dependencyTree ?? CAPTURED_JAVA.dependencyTree.boot3);
      }
      if (args.includes("spotless:apply")) {
        return fill(overrides.spotless ?? CAPTURED_JAVA.spotless.pass);
      }
      if (args.includes("test-compile")) {
        return fill(overrides.compile ?? CAPTURED_JAVA.compile.pass);
      }
      if (args.includes("checkstyle:check")) {
        return fill(overrides.checkstyle ?? CAPTURED_JAVA.checkstyle.pass);
      }
      if (args.includes("-Dgroups=numenor-architecture")) {
        return fill(overrides.archunit ?? CAPTURED_JAVA.archunit.pass);
      }
      if (args.includes("-DexcludedGroups=numenor-architecture")) {
        return fill(overrides.tests ?? CAPTURED_JAVA.tests.pass);
      }
      return { exitCode: 0, stdout: "", stderr: "" };
    },
  };
}

function memoryPorts(root: string, files: Record<string, string>, runner: ProcessRunner): Ports {
  const map = new Map(Object.entries(files).map(([path, text]) => [`${root}/${path}`, text]));
  const isDir = (path: string) => [...map.keys()].some((key) => key.startsWith(`${path}/`));
  const fs: FileSystem = {
    exists: (path) => map.has(path) || isDir(path),
    isDirectory: isDir,
    readDirectory: (path) => [
      ...new Set(
        [...map.keys()]
          .filter((key) => key.startsWith(`${path}/`))
          .map((key) => key.slice(path.length + 1).split("/")[0] ?? ""),
      ),
    ],
    readText(path) {
      const text = map.get(path);
      if (text === undefined) throw new Error(`missing ${path}`);
      return text;
    },
    writeText: (path, text) => void map.set(path, text),
    realPath: (path) => path,
    remove: (path) => void map.delete(path),
    copyToTempDir: (src) => `${src}.tmp`,
    removeDirectory: () => undefined,
  };
  const git: Git = {
    topLevel: () => root,
    hasTrackedChanges: () => false,
    currentBranch: () => "main",
    resolveCommit: () => "c1",
    mergeBase: () => "c1",
    showFile: () => undefined,
    changedFiles: () => [],
    initSnapshot: () => true,
    ignoredFiles: () => [],
    modifiedFiles: () => [],
  };
  return {
    fs,
    git,
    runner,
    output: { isTerminal: false, write: () => undefined, writeError: () => undefined },
    clock: { now: () => 0 },
    kit: () => {
      throw new Error("not needed");
    },
    languages: LANGUAGES,
  };
}

describe("isMavenTool", () => {
  it("recognizes mvn and mvnw with or without paths or Windows extensions", () => {
    for (const tool of [
      "mvn",
      "./mvnw",
      "mvnw",
      "/usr/bin/mvn",
      "./mvnw.cmd",
      "C:\\bin\\mvn.bat",
    ]) {
      expect(isMavenTool(tool), tool).toBe(true);
    }
    for (const tool of ["uv", "npx", "npm", "ruff", "eslint", "fake"]) {
      expect(isMavenTool(tool), tool).toBe(false);
    }
  });
});

describe("checkStepOutput", () => {
  it("leaves out npm notice run lines from stderr while keeping stdout, npm error and other npm notices", () => {
    const out = checkStepOutput({
      stdout: "Test Files  1 failed (1)\nnpm notice run kept on stdout\n",
      stderr: [
        "npm notice run myapp@1.0.0 test",
        "npm notice run vitest run",
        "npm notice New major version of npm available!",
        "npm error Lifecycle script `test` failed with error:",
        "",
      ].join("\n"),
    });
    expect(out).toBe(
      [
        "Test Files  1 failed (1)",
        "npm notice run kept on stdout",
        "npm notice New major version of npm available!",
        "npm error Lifecycle script `test` failed with error:",
      ].join("\n"),
    );
  });

  it("returns empty string when stdout is empty and stderr holds only npm notice run lines", () => {
    expect(
      checkStepOutput({
        stdout: "",
        stderr: "npm notice run myapp@1.0.0 test\nnpm notice run exit 2\n",
      }),
    ).toBe("");
  });

  it("strips npm notice run lines before applying the 100-line limit", () => {
    const hundred = Array.from({ length: 100 }, (_, i) => `out ${String(i + 1)}`).join("\n");
    const notices = "npm notice run myapp@1.0.0 test\nnpm notice run vitest run\n";
    expect(checkStepOutput({ stdout: `${hundred}\n`, stderr: notices })).toBe(hundred);

    const hundredOne = Array.from({ length: 101 }, (_, i) => `out ${String(i + 1)}`).join("\n");
    const trimmed = checkStepOutput({ stdout: `${hundredOne}\n`, stderr: notices });
    expect(trimmed).toContain("(1 earlier line left out; the check log has them all)\nout 2\n");
    expect(trimmed).not.toContain("npm notice run ");
  });
});

describe("failureDetail", () => {
  it("extracts Maven [ERROR] lines from stdout even when stderr holds Picked up JAVA_TOOL_OPTIONS", () => {
    for (const tool of ["mvn", "./mvnw"]) {
      const detail = failureDetail(tool, REAL_MAVEN_PLUGIN_FAILURE);
      expect(detail).toContain(
        "[ERROR] Plugin com.diffplug.spotless:spotless-maven-plugin:3.12.0 or one of its dependencies could not be resolved:",
      );
      expect(detail).toContain("Cannot access central");
      expect(detail).not.toContain("Picked up JAVA_TOOL_OPTIONS");
      expect(detail).not.toContain("[INFO]");
    }

    const pomDetail = failureDetail("mvn", REAL_MAVEN_POM_FAILURE);
    expect(pomDetail).toContain("Non-resolvable parent POM");
    expect(pomDetail).not.toContain("Picked up JAVA_TOOL_OPTIONS");
    expect(pomDetail).not.toContain("[INFO]");
  });

  it("extracts [ERROR] lines from captured real Spotless and Checkstyle failures with JVM preamble", () => {
    const spotless = failureDetail("mvn", {
      ...CAPTURED_JAVA.spotless.failTwoFiles,
      stderr: "Picked up JAVA_TOOL_OPTIONS: -Xmx1g\n",
    });
    expect(spotless).toContain("spotless-maven-plugin:3.12.0:check");
    expect(spotless).not.toContain("Picked up JAVA_TOOL_OPTIONS");
    expect(spotless).not.toContain("[INFO]");

    const checkstyle = failureDetail("mvn", {
      ...CAPTURED_JAVA.checkstyle.fail,
      stderr: "Picked up _JAVA_OPTIONS: -Duser.timezone=UTC\n",
    });
    expect(checkstyle).toContain("There are 14 errors reported by Checkstyle");
    expect(checkstyle).not.toContain("Picked up _JAVA_OPTIONS");
  });

  it("falls back to the last 20 lines of stdout and stderr when Maven prints no [ERROR] lines", () => {
    const thirtyLines = Array.from({ length: 30 }, (_, i) => `line ${String(i + 1)}`).join("\n");
    const detail = failureDetail("mvn", {
      exitCode: 1,
      stdout: `${thirtyLines}\n`,
      stderr: "Picked up JAVA_TOOL_OPTIONS: -Dfile.encoding=UTF-8\n",
    });
    expect(detail.split("\n")).toHaveLength(20);
    expect(detail).not.toContain("line 10");
    expect(detail).toContain("line 11");
    expect(detail).toContain("line 30");
    expect(detail).not.toContain("Picked up JAVA_TOOL_OPTIONS");

    const combined = failureDetail("mvn", {
      exitCode: 1,
      stdout: `${Array.from({ length: 18 }, (_, i) => `out ${String(i + 1)}`).join("\n")}\n`,
      stderr: [
        "Picked up JAVA_TOOL_OPTIONS: -Dfile.encoding=UTF-8",
        "err 1",
        "err 2",
        "err 3",
        "err 4",
        "",
      ].join("\n"),
    });
    expect(combined.split("\n")).toHaveLength(20);
    expect(combined).not.toContain("out 2\n");
    expect(combined).toContain("out 3");
    expect(combined).toContain("err 4");
    expect(combined).not.toContain("Picked up JAVA_TOOL_OPTIONS");

    const stderrOnly = failureDetail("mvn", {
      exitCode: 1,
      stdout: "",
      stderr: "COMPILATION ERROR\n",
    });
    expect(stderrOnly).toBe("COMPILATION ERROR");

    const preambleOnly = failureDetail("mvn", {
      exitCode: 1,
      stdout: "",
      stderr: "Picked up JAVA_TOOL_OPTIONS: -Dfile.encoding=UTF-8\n",
    });
    expect(preambleOnly).toBe("");
  });

  it("for non-Maven tools, returns stderr without JVM Picked up lines, else the last 20 lines of stdout", () => {
    expect(
      failureDetail("uv", {
        exitCode: 2,
        stdout: "ignored stdout",
        stderr: "error: invalid value for '--output-format'\n",
      }),
    ).toBe("error: invalid value for '--output-format'");

    expect(
      failureDetail("npx", {
        exitCode: 2,
        stdout: "ignored stdout",
        stderr: "Picked up JAVA_TOOL_OPTIONS: -Xmx512m\nOops! Something went wrong!\n",
      }),
    ).toBe("Oops! Something went wrong!");

    const longStderr = Array.from({ length: 25 }, (_, i) => `err ${String(i + 1)}`).join("\n");
    expect(failureDetail("uv", { exitCode: 2, stdout: "", stderr: `${longStderr}\n` })).toBe(
      longStderr,
    );

    expect(
      failureDetail("npx", {
        exitCode: 2,
        stdout: "src/app.ts(1,1): error TS2322: bad type\n",
        stderr: "NOTE: Picked up JDK_JAVA_OPTIONS: --add-opens=java.base/java.lang=ALL-UNNAMED\n",
      }),
    ).toBe("src/app.ts(1,1): error TS2322: bad type");

    expect(
      failureDetail("mvn", {
        exitCode: 1,
        stdout: "compiling...\nunexpected JVM abort\n",
        stderr: "NOTE: Picked up JDK_JAVA_OPTIONS: -Dfile.encoding=UTF-8\n",
      }),
    ).toBe("compiling...\nunexpected JVM abort");

    const longStdout = Array.from({ length: 30 }, (_, i) => `out ${String(i + 1)}`).join("\n");
    const tail = failureDetail("uv", { exitCode: 2, stdout: `${longStdout}\n`, stderr: "" });
    expect(tail.split("\n")).toHaveLength(20);
    expect(tail).not.toContain("out 10");
    expect(tail).toContain("out 11");
    expect(tail).toContain("out 30");
  });

  it("strips npm notice run lines from stderr and falls back to stdout when only notices remain", () => {
    expect(
      failureDetail("npx", {
        exitCode: 2,
        stdout: "ignored stdout\n",
        stderr: [
          "npm notice run myapp@1.0.0 npx",
          "npm notice run 'eslint' --flag-that-does-not-exist",
          "Invalid option '--flag-that-does-not-exist'",
          "",
        ].join("\n"),
      }),
    ).toBe("Invalid option '--flag-that-does-not-exist'");

    expect(
      failureDetail("npx", {
        exitCode: 2,
        stdout: "src/app.ts(1,1): error TS2322: bad type\n",
        stderr: "npm notice run myapp@1.0.0 npx\nnpm notice run 'tsc' --noEmit\n",
      }),
    ).toBe("src/app.ts(1,1): error TS2322: bad type");

    expect(
      failureDetail("npm", {
        exitCode: 1,
        stdout: "",
        stderr: [
          "npm notice run myapp@1.0.0 test",
          "npm notice run vitest run",
          "npm error Lifecycle script `test` failed with error:",
          "",
        ].join("\n"),
      }),
    ).toBe("npm error Lifecycle script `test` failed with error:");

    expect(
      failureDetail("npm", {
        exitCode: 2,
        stdout: "",
        stderr: "npm notice run myapp@1.0.0 test\nnpm notice run exit 2\n",
      }),
    ).toBe("");

    expect(
      failureDetail("mvn", {
        exitCode: 1,
        stdout: "compiling...\nunexpected failure\n",
        stderr: "npm notice run myapp@1.0.0 check\n",
      }),
    ).toBe("compiling...\nunexpected failure");
  });
});

describe("failureSummaryLine", () => {
  it("picks the real Maven error line, skipping BUILD FAILURE and JVM preamble", () => {
    expect(failureSummaryLine("mvn", REAL_MAVEN_PLUGIN_FAILURE)).toBe(
      "Plugin com.diffplug.spotless:spotless-maven-plugin:3.12.0 or one of its dependencies could not be resolved:",
    );
    expect(failureSummaryLine("mvn", REAL_MAVEN_POM_FAILURE)).toBe(
      "Some problems were encountered while processing the POMs:",
    );
    expect(
      failureSummaryLine("mvn", {
        ...CAPTURED_JAVA.checkstyle.fail,
        stderr: "Picked up JAVA_TOOL_OPTIONS: -Dfile.encoding=UTF-8\n",
      }),
    ).toBe(
      "Failed to execute goal org.apache.maven.plugins:maven-checkstyle-plugin:3.6.0:check (default-cli) on project myapp: Failed during checkstyle execution: There are 14 errors reported by Checkstyle 14.5.0 with .numenor/checkstyle.xml ruleset.",
    );
    expect(
      failureSummaryLine("mvn", {
        exitCode: 1,
        stdout: "[ERROR] Tests run: 1, Failures: 1\n",
        stderr: "",
      }),
    ).toBe("Tests run: 1, Failures: 1");
    expect(
      failureSummaryLine("mvn", {
        exitCode: 1,
        stdout: "line 1\nline 2\nfinal error\n",
        stderr: "Picked up JAVA_TOOL_OPTIONS: -Dfile.encoding=UTF-8\n",
      }),
    ).toBe("final error");
    expect(
      failureSummaryLine("mvn", {
        exitCode: 1,
        stdout: "",
        stderr: "Picked up JAVA_TOOL_OPTIONS: -Dfile.encoding=UTF-8\n",
      }),
    ).toBeUndefined();
  });

  it("picks the first meaningful line for non-Maven tools", () => {
    expect(
      failureSummaryLine("uv", {
        exitCode: 1,
        stdout: "",
        stderr: "Picked up JAVA_TOOL_OPTIONS: -Xmx1g\nNo such file\nmore detail\n",
      }),
    ).toBe("No such file");
    expect(
      failureSummaryLine("npx", {
        exitCode: 2,
        stdout: "",
        stderr: [
          "npm notice run myapp@1.0.0 npx",
          "npm notice run 'eslint' --bad",
          "Invalid option '--bad'",
          "",
        ].join("\n"),
      }),
    ).toBe("Invalid option '--bad'");
    expect(
      failureSummaryLine("npx", {
        exitCode: 2,
        stdout: "real stdout error\n",
        stderr: "npm notice run myapp@1.0.0 npx\nnpm notice run 'tsc' --noEmit\n",
      }),
    ).toBe("real stdout error");
    expect(
      failureSummaryLine("npm", {
        exitCode: 1,
        stdout: "",
        stderr: "npm notice run myapp@1.0.0 test\nnpm notice run exit 1\n",
      }),
    ).toBeUndefined();
    expect(failureSummaryLine("uv", { exitCode: 1, stdout: "", stderr: "" })).toBeUndefined();
  });
});

describe("replayed tool failures end to end", () => {
  const JAVA_INIT = ["init", "--java", "--pattern", "hexagonal", "--package", "com.myapp"];

  it("shows Maven [ERROR] lines instead of Picked up JAVA_TOOL_OPTIONS during Java init", () => {
    const depTreeDir = makeJavaRepo();
    const depTreeFail = main(JAVA_INIT, {
      version: "0.4.1",
      cwd: depTreeDir,
      ports: { runner: javaRunner({ dependencyTree: REAL_MAVEN_POM_FAILURE }) },
    });
    expect(depTreeFail.exitCode).toBe(1);
    expect(depTreeFail.stderr).toContain("Non-resolvable parent POM");
    expect(depTreeFail.stderr).not.toContain("Picked up JAVA_TOOL_OPTIONS");

    const spotlessDir = makeJavaRepo();
    const spotlessFail = main(JAVA_INIT, {
      version: "0.4.1",
      cwd: spotlessDir,
      ports: { runner: javaRunner({ spotless: REAL_MAVEN_PLUGIN_FAILURE }) },
    });
    expect(spotlessFail.exitCode).toBe(1);
    expect(spotlessFail.stderr).toContain(
      "[ERROR] Plugin com.diffplug.spotless:spotless-maven-plugin:3.12.0 or one of its dependencies could not be resolved:",
    );
    expect(spotlessFail.stderr).not.toContain("Picked up JAVA_TOOL_OPTIONS");

    const noErrorTagDir = makeJavaRepo();
    const thirtyLines = Array.from({ length: 30 }, (_, i) => `[INFO] step ${String(i + 1)}`).join(
      "\n",
    );
    const noErrorTagFail = main(JAVA_INIT, {
      version: "0.4.1",
      cwd: noErrorTagDir,
      ports: {
        runner: javaRunner({
          compile: {
            exitCode: 1,
            stdout: `${thirtyLines}\n`,
            stderr: "Picked up JAVA_TOOL_OPTIONS: -Dfile.encoding=UTF-8\n",
          },
        }),
      },
    });
    expect(noErrorTagFail.exitCode).toBe(1);
    expect(noErrorTagFail.stderr).toContain("[INFO] step 11");
    expect(noErrorTagFail.stderr).toContain("[INFO] step 30");
    expect(noErrorTagFail.stderr).not.toContain("[INFO] step 10");
    expect(noErrorTagFail.stderr).not.toContain("Picked up JAVA_TOOL_OPTIONS");
  });

  it("shows Maven's real error in check step failure notes instead of Picked up JAVA_TOOL_OPTIONS", () => {
    const dir = makeJavaRepo();
    const init = main(JAVA_INIT, {
      version: "0.4.1",
      cwd: dir,
      ports: { runner: javaRunner({}) },
    });
    expect(init.exitCode).toBe(0);
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "adopt");

    const failedCheck = main(["check"], {
      version: "0.4.1",
      cwd: dir,
      ports: { runner: javaRunner({ spotless: REAL_MAVEN_PLUGIN_FAILURE }) },
    });
    expect(failedCheck.exitCode).toBe(1);
    expect(failedCheck.stdout).toMatch(/FAILED {3}spotless \(/);
    expect(failedCheck.stdout).toContain(
      "  spotless (exit code 1: Plugin com.diffplug.spotless:spotless-maven-plugin:3.12.0 or one of its dependencies could not be resolved:)",
    );
    expect(failedCheck.stdout).not.toContain("  spotless (exit code 1: Picked up");

    const noErrorLinesCheck = main(["check"], {
      version: "0.4.1",
      cwd: dir,
      ports: {
        runner: javaRunner({
          compile: {
            exitCode: 1,
            stdout: "compiling...\nunexpected JVM abort\n",
            stderr: "Picked up JAVA_TOOL_OPTIONS: -Dfile.encoding=UTF-8\n",
          },
        }),
      },
    });
    expect(noErrorLinesCheck.exitCode).toBe(1);
    expect(noErrorLinesCheck.stdout).toContain(
      "  clean test-compile (exit code 1: unexpected JVM abort)",
    );

    const zeroExitCheckstyle = main(["check"], {
      version: "0.4.1",
      cwd: dir,
      ports: {
        runner: {
          run(command, args, cwd) {
            if (args.includes("checkstyle:check")) {
              mkdirSync(join(cwd, "target"), { recursive: true });
              writeFileSync(
                join(cwd, "target/checkstyle-result.xml"),
                `<?xml version="1.0" encoding="UTF-8"?>\n<checkstyle version="14.5.0"><file name="${join(cwd, "src/main/java/com/myapp/App.java")}"><error line="1" severity="error" message="Missing Javadoc" source="com.puppycrawl.tools.checkstyle.checks.javadoc.MissingJavadocTypeCheck"/></file></checkstyle>\n`,
              );
              return CAPTURED_JAVA.checkstyle.pass;
            }
            return javaRunner({}).run(command, args, cwd);
          },
        },
      },
    });
    expect(zeroExitCheckstyle.exitCode).toBe(1);
    expect(zeroExitCheckstyle.stdout).toContain(
      "  checkstyle:check (exit code 0: 1 violation (MissingJavadocType))",
    );
    expect(zeroExitCheckstyle.stdout).not.toContain("  checkstyle:check (exit code 0: [INFO]");
  });

  it("keeps Ruff, basedpyright and ESLint failure details unchanged", () => {
    const root = "/repo";

    const ruffError = findStale(
      memoryPorts(
        root,
        {
          "pyproject.toml":
            '[tool.ruff]\n[tool.ruff.lint.extend-per-file-ignores]\n"myapp/a.py" = ["F401"]\n',
        },
        { run: () => ({ exitCode: 2, stdout: "", stderr: "ruff failed: invalid config\n" }) },
      ),
      root,
      "lint",
    );
    expect(ruffError.error).toContain("ruff failed: invalid config");

    const pyrightError = findStale(
      memoryPorts(
        root,
        {
          "pyproject.toml": "[tool.ruff]\n",
          ".basedpyright/baseline.json": JSON.stringify({
            files: {
              "./myapp/a.py": [
                {
                  code: "reportUnknownVariableType",
                  range: { startColumn: 0, endColumn: 1, lineCount: 1 },
                },
              ],
            },
          }),
        },
        {
          run: (_command, args) =>
            args.includes("basedpyright")
              ? { exitCode: 2, stdout: "", stderr: "basedpyright: invalid baseline\n" }
              : { exitCode: 0, stdout: "[]", stderr: "" },
        },
      ),
      root,
      "types",
    );
    expect(pyrightError.error).toContain("basedpyright: invalid baseline");

    const eslintError = findStaleTypescript(
      memoryPorts(
        root,
        { "eslint-suppressions.json": "{}\n" },
        {
          run: () => ({
            exitCode: 2,
            stdout: "",
            stderr: "Oops! Something went wrong! ESLint: 10.17.0\n",
          }),
        },
      ),
      root,
      "lint",
    );
    expect(eslintError.error).toContain("Oops! Something went wrong! ESLint: 10.17.0");
  });

  it("never takes TypeScript baseline failure details from npm notice run lines", () => {
    const root = "/repo";

    const eslintNoticeAndError = findStaleTypescript(
      memoryPorts(
        root,
        { "eslint-suppressions.json": "{}\n" },
        {
          run: () => ({
            exitCode: 2,
            stdout: "",
            stderr: [
              "npm notice run myapp@1.0.0 npx",
              "npm notice run 'eslint' . --prune-suppressions",
              "Oops! Something went wrong! ESLint: 10.17.0",
              "",
            ].join("\n"),
          }),
        },
      ),
      root,
      "lint",
    );
    expect(eslintNoticeAndError.error).toContain("Oops! Something went wrong! ESLint: 10.17.0");
    expect(eslintNoticeAndError.error).not.toContain("npm notice run ");

    const tscNoticeOnlyOnStderr = findStaleTypescript(
      memoryPorts(
        root,
        {
          ".numenor-baseline/types.json": JSON.stringify({
            files: { "src/core/bad.ts": { TS2322: 1 } },
          }),
        },
        {
          run: () => ({
            exitCode: 2,
            stdout: "Version 6.0.3: unknown compiler option '--bad'\n",
            stderr: "npm notice run myapp@1.0.0 npx\nnpm notice run 'tsc' --noEmit\n",
          }),
        },
      ),
      root,
      "types",
    );
    expect(tscNoticeOnlyOnStderr.error).toContain("unknown compiler option '--bad'");
    expect(tscNoticeOnlyOnStderr.error).not.toContain("npm notice run ");
  });
});
