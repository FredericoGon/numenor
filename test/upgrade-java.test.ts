import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readJavaKit } from "../src/adapters/kit.ts";
import {
  addNewJavaViolations,
  CHECKSTYLE_REPORT,
  JAVA_FORMAT_BASELINE,
  JAVA_LINT_BASELINE,
} from "../src/core/languages/java/baselines.ts";
import type { JavaKit } from "../src/core/languages/java/kit.ts";
import {
  NUMENOR_END,
  NUMENOR_START,
  pomProfileMatches,
  renderPomProfile,
  replaceMarkedProfile,
} from "../src/core/languages/java/pom-text.ts";
import type { JavaSettings } from "../src/core/languages/java/settings.ts";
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
const TAB_COMMENTS_POM = readFileSync(
  join(repoRoot, "test/fixtures/java/projects/tab-comments-pom/pom.xml"),
  "utf8",
);

const MVN_VERSION_21 = [
  "Apache Maven 3.10.0 (c43a36b8d67be7e0805a411bc0898af1a51f5472)",
  "Java version: 21.0.13.0.3, vendor: Arch Linux, runtime: /usr/lib/jvm/java-21-openjdk",
  "",
].join("\n");

const SIMPLE_POM = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Project header comment -->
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
<!-- Project footer comment -->
`;

const KIT_V1: JavaKit = readJavaKit();
const KIT_V2: JavaKit = {
  ...KIT_V1,
  checkstyleXml: `${KIT_V1.checkstyleXml}\n<!-- new checkstyle rule -->\n`,
  versions: {
    ...KIT_V1.versions,
    "com.puppycrawl.tools:checkstyle": "15.0.0",
    "com.google.errorprone:error_prone_core": "2.99.0",
  },
};

/** Real captured Error Prone diagnostics (without the two NullAway lines so check can pass). */
const COMPILE_ERRORPRONE_ONLY: RunResult = {
  ...CAPTURED.compile.failWarningsMode,
  stdout: CAPTURED.compile.failWarningsMode.stdout
    .split("\n")
    .filter((line) => !line.includes("[NullAway]") && !line.includes("http://t.uber.com/nullaway"))
    .join("\n"),
};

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

function fillProject(result: RunResult, cwd: string): RunResult {
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.replaceAll("<project>", cwd),
    stderr: result.stderr.replaceAll("<project>", cwd),
  };
}

/** Tools that pass cleanly, as the real ones do on a clean Java project. */
const quietRunner: ProcessRunner = {
  run(_command, args, cwd) {
    if (args.includes("--version")) return { exitCode: 0, stdout: MVN_VERSION_21, stderr: "" };
    if (args.includes("dependency:tree")) return fillProject(CAPTURED.dependencyTree.boot3, cwd);
    if (args.includes("spotless:apply")) return fillProject(CAPTURED.spotless.pass, cwd);
    if (args.includes("test-compile")) {
      write(cwd, { "target/test-classes/com/myapp/NumenorArchitectureTest.class": "compiled" });
      return fillProject(CAPTURED.compile.pass, cwd);
    }
    if (args.includes("checkstyle:check")) {
      write(cwd, { [CHECKSTYLE_REPORT]: CHECKSTYLE_CLEAN_XML.replaceAll("<project>", cwd) });
      return fillProject(CAPTURED.checkstyle.pass, cwd);
    }
    if (args.includes("-Dgroups=numenor-architecture")) {
      return fillProject(CAPTURED.archunit.pass, cwd);
    }
    if (args.includes("-DexcludedGroups=numenor-architecture")) {
      return fillProject(CAPTURED.tests.pass, cwd);
    }
    return { exitCode: 0, stdout: "", stderr: "" };
  },
};

/** Replays real tool outputs for violations that the newer kit finds: Spotless, Error Prone, Checkstyle. */
const strictRunner: ProcessRunner = {
  run(_command, args, cwd) {
    if (args.includes("spotless:apply")) {
      write(cwd, {
        "src/main/java/com/myapp/core/BadFormatOne.java":
          "package com.myapp.core;\n\npublic class BadFormatOne {}\n",
      });
      return fillProject(CAPTURED.spotless.pass, cwd);
    }
    if (args.includes("test-compile")) {
      write(cwd, { "target/test-classes/com/myapp/NumenorArchitectureTest.class": "compiled" });
      return fillProject(COMPILE_ERRORPRONE_ONLY, cwd);
    }
    if (args.includes("checkstyle:check")) {
      write(cwd, { [CHECKSTYLE_REPORT]: CHECKSTYLE_VIOLATIONS_XML.replaceAll("<project>", cwd) });
      return fillProject(CAPTURED.checkstyle.fail, cwd);
    }
    return quietRunner.run(_command, args, cwd);
  },
};

function run(dir: string, version: string, kit: JavaKit, runner: ProcessRunner, ...args: string[]) {
  return main(args, { version, cwd: dir, ports: { runner, kit: () => kit } });
}

function adoptedOnMain(extra: Record<string, string> = {}, subdir?: string): string {
  const repo = mkdtempSync(join(tmpdir(), "numenor-upgrade-java-"));
  temps.push(repo);
  sh(repo, "git", "init", "-q", "-b", "main");
  sh(repo, "git", "config", "user.email", "t@example.com");
  sh(repo, "git", "config", "user.name", "t");
  const project = subdir === undefined ? repo : join(repo, subdir);
  write(project, {
    ".gitignore": "target/\nnode_modules/\n",
    "pom.xml": SIMPLE_POM,
    "src/main/java/com/myapp/core/BadFormatOne.java":
      "package com.myapp.core;\npublic class BadFormatOne{}\n",
    ...extra,
  });
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-q", "-m", "start");
  const init = run(
    project,
    "0.4.0",
    KIT_V1,
    quietRunner,
    "init",
    "--java",
    "--pattern",
    "hexagonal",
    "--package",
    "com.myapp",
  );
  if (init.exitCode !== 0) throw new Error(`${init.stdout}\n${init.stderr}`);
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-q", "-m", "adopt");
  sh(repo, "git", "checkout", "-q", "-b", "upgrade");
  return project;
}

function installKit(dir: string, version: string, extra: Record<string, unknown> = {}): void {
  const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as object;
  const devDependencies = { "@fredericogon/numenor": version };
  const text = JSON.stringify({ ...manifest, devDependencies, ...extra }, null, 2);
  writeFileSync(join(dir, "package.json"), `${text}\n`);
  const lock = { lockfileVersion: 3, packages: { "": { devDependencies } } };
  writeFileSync(join(dir, "package-lock.json"), `${JSON.stringify(lock, null, 2)}\n`);
}

function memoryFs(
  root: string,
  files: Record<string, string>,
): FileSystem & { files: Map<string, string> } {
  const map = new Map(Object.entries(files).map(([path, text]) => [`${root}/${path}`, text]));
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

function memoryGit(root: string, fs: FileSystem & { files: Map<string, string> }): Git {
  const snapshots = new Map<string, Map<string, string>>();
  return {
    topLevel: () => root,
    hasTrackedChanges: () => false,
    currentBranch: () => "upgrade",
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

describe("replaceMarkedProfile", () => {
  it("replaces the marked region while keeping tabs, comments and surrounding XML intact", () => {
    const renderedV2 = renderPomProfile(KIT_V2);
    const updated = replaceMarkedProfile(TAB_COMMENTS_POM, renderedV2);

    expect(pomProfileMatches(updated, renderedV2)).toBe(true);
    expect(updated).toContain("<version>15.0.0</version>");
    expect(updated).toContain("<version>2.99.0</version>");
    expect(updated).toContain("\t\t<profile>");
    expect(updated).toContain("<!-- Leading comment before project -->");
    expect(updated).toContain("<!-- Commented-out profiles block");
    expect(updated).toContain("<!-- Trailing comment before closing project tag -->");
    expect(updated).toContain("<!-- Comment after </project> -->");
  });

  it("keeps CRLF line endings when rewriting a CRLF pom.xml", () => {
    const crlfPom = TAB_COMMENTS_POM.replaceAll("\n", "\r\n");
    const renderedV2 = renderPomProfile(KIT_V2);
    const updated = replaceMarkedProfile(crlfPom, renderedV2);

    expect(pomProfileMatches(updated, renderedV2)).toBe(true);
    expect(updated).not.toMatch(/(?<!\r)\n/);
  });

  it("refuses when markers are missing, duplicated or reversed", () => {
    const rendered = renderPomProfile(KIT_V1);
    expect(() => replaceMarkedProfile(SIMPLE_POM, rendered)).toThrow(/marked region/i);
    expect(() =>
      replaceMarkedProfile(`<project>${NUMENOR_END}${NUMENOR_START}</project>`, rendered),
    ).toThrow(/marked region/i);
    expect(() =>
      replaceMarkedProfile(
        `<project>${NUMENOR_START}${NUMENOR_START}${NUMENOR_END}</project>`,
        rendered,
      ),
    ).toThrow(/marked region/i);
  });
});

describe("addNewJavaViolations", () => {
  const ROOT = "/repo";
  const SETTINGS: JavaSettings = {
    version: 1,
    language: "java",
    pattern: "hexagonal",
    package: "com.myapp",
    buildTool: "maven",
    baseBranch: "main",
    legacyModules: [],
  };

  it("preserves existing entries, adds only grown/new violations, skips NullAway and cleans up arch test", () => {
    const fs = memoryFs(ROOT, {
      "src/main/java/com/myapp/core/BadFormatOne.java": "package com.myapp.core;\nclass A{}\n",
      [JAVA_FORMAT_BASELINE]: `${JSON.stringify({ files: ["src/main/java/com/myapp/core/AlreadyBaselined.java"] }, null, 2)}\n`,
      [JAVA_LINT_BASELINE]: `${JSON.stringify(
        {
          files: {
            "src/main/java/com/myapp/legacy/checkstyle_violations.java": {
              "checkstyle:ConstantName": 1,
              "checkstyle:MissingJavadocMethod": 1,
              "checkstyle:StaleRule": 3,
            },
          },
        },
        null,
        2,
      )}\n`,
    });
    const runner: ProcessRunner = {
      run(_command, args, cwd) {
        if (args.includes("spotless:apply")) {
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
    const ports: Ports = {
      fs,
      git: memoryGit(ROOT, fs),
      runner,
      output: { isTerminal: false, write: () => undefined, writeError: () => undefined },
      clock: { now: () => 0 },
      languages: LANGUAGES,
      kit: () => KIT_V2,
    };

    const { added, nullAway } = addNewJavaViolations(ports, ROOT, SETTINGS);

    // Cleaned up compiled architecture test class.
    expect(fs.exists(`${ROOT}/target/test-classes/com/myapp/NumenorArchitectureTest.class`)).toBe(
      false,
    );
    // NullAway is never baselined, but reported apart.
    expect(nullAway).toHaveLength(2);
    const lintText = fs.readText(`${ROOT}/${JAVA_LINT_BASELINE}`);
    expect(lintText).not.toContain("NullAway");
    expect(added.some((line) => line.includes("NullAway"))).toBe(false);

    // Existing entries stay untouched (including stale ones); grown counts are raised.
    const lint = JSON.parse(lintText) as { files: Record<string, Record<string, number>> };
    expect(lint.files["src/main/java/com/myapp/legacy/checkstyle_violations.java"]).toMatchObject({
      "checkstyle:ConstantName": 1,
      "checkstyle:MissingJavadocMethod": 2,
      "checkstyle:StaleRule": 3,
    });
    expect(added).toContain(
      "lint baseline: src/main/java/com/myapp/legacy/checkstyle_violations.java checkstyle:MissingJavadocMethod",
    );
    expect(added).not.toContain(
      "lint baseline: src/main/java/com/myapp/legacy/checkstyle_violations.java checkstyle:ConstantName",
    );
    expect(added).toContain(
      "lint baseline: src/main/java/com/myapp/core/WarnIssues.java errorprone:MissingOverride",
    );
    expect(added).toContain("format baseline: src/main/java/com/myapp/core/BadFormatOne.java");

    const format = JSON.parse(fs.readText(`${ROOT}/${JAVA_FORMAT_BASELINE}`)) as {
      files: string[];
    };
    expect(format.files).toEqual([
      "src/main/java/com/myapp/core/AlreadyBaselined.java",
      "src/main/java/com/myapp/core/BadFormatOne.java",
    ]);
  });

  it("cleans up NumenorArchitectureTest.class even when checkstyle fails", () => {
    const fs = memoryFs(ROOT, {});
    const runner: ProcessRunner = {
      run(_command, args, cwd) {
        if (args.includes("spotless:apply")) return CAPTURED.spotless.pass;
        if (args.includes("test-compile")) {
          fs.writeText(`${cwd}/target/test-classes/com/myapp/NumenorArchitectureTest.class`, "x");
          return CAPTURED.compile.pass;
        }
        if (args.includes("checkstyle:check")) {
          return { exitCode: 2, stdout: "", stderr: "checkstyle crashed" };
        }
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    };
    const ports: Ports = {
      fs,
      git: memoryGit(ROOT, fs),
      runner,
      output: { isTerminal: false, write: () => undefined, writeError: () => undefined },
      clock: { now: () => 0 },
      languages: LANGUAGES,
      kit: () => KIT_V2,
    };

    expect(() => addNewJavaViolations(ports, ROOT, SETTINGS)).toThrow(/checkstyle:check failed/);
    expect(fs.exists(`${ROOT}/target/test-classes/com/myapp/NumenorArchitectureTest.class`)).toBe(
      false,
    );
  });
});

describe("numenor upgrade on a Java project", { timeout: 30_000 }, () => {
  it("rewrites exactly the kit-owned files, reports them, and preserves project files and pom comments", () => {
    const dir = adoptedOnMain();
    const result = run(dir, "0.5.0", KIT_V2, quietRunner, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).toContain("Númenor upgraded to 0.5.0");
    expect(result.stdout).toContain("  .numenor/README.md");
    expect(result.stdout).toContain("  .numenor/checkstyle.xml");
    expect(result.stdout).toContain("  .numenor/versions.json");
    expect(result.stdout).toContain("  pom.xml (numenor profile)");
    expect(result.stdout).not.toContain("Changed baseline files:");
    expect(result.stdout).toContain("no baseline grew");

    expect(readFileSync(join(dir, ".numenor/README.md"), "utf8")).toContain("Númenor 0.5.0");
    expect(readFileSync(join(dir, ".numenor/checkstyle.xml"), "utf8")).toContain(
      "new checkstyle rule",
    );
    const pom = readFileSync(join(dir, "pom.xml"), "utf8");
    expect(pomProfileMatches(pom, renderPomProfile(KIT_V2))).toBe(true);
    expect(pom).toContain("<!-- Project header comment -->");
    expect(pom).toContain("<!-- Project footer comment -->");
    expect(
      existsSync(join(dir, "target/test-classes/com/myapp/NumenorArchitectureTest.class")),
    ).toBe(false);

    const changed = sh(dir, "git", "status", "--porcelain", "--untracked-files=all")
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => line.slice(3))
      .sort();

    expect(changed).toEqual([
      ".numenor/README.md",
      ".numenor/checkstyle.xml",
      ".numenor/versions.json",
      "pom.xml",
    ]);
    expect(sh(dir, "git", "diff", "--", "src", "numenor.json", "CLAUDE.md", "docs")).toBe("");
  });

  it("baselines rules the new version adds, lists them, and leaves check passing on an upgrade-only branch", () => {
    const dir = adoptedOnMain();
    const result = run(dir, "0.5.0", KIT_V2, strictRunner, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).toContain(
      [
        "  pom.xml (numenor profile)",
        "",
        "Changed baseline files:",
        "  .numenor-baseline/format.json",
        "  .numenor-baseline/lint.json",
        "",
        "Added ",
      ].join("\n"),
    );
    expect(result.stdout).toContain(
      "lint baseline: src/main/java/com/myapp/core/WarnIssues.java errorprone:MissingOverride",
    );
    expect(result.stdout).toContain(
      "lint baseline: src/main/java/com/myapp/legacy/checkstyle_violations.java checkstyle:MissingJavadocMethod (2 more)",
    );
    expect(result.stdout).toContain(
      "format baseline: src/main/java/com/myapp/core/BadFormatOne.java",
    );
    expect(JSON.parse(readFileSync(join(dir, JAVA_FORMAT_BASELINE), "utf8"))).toEqual({
      files: ["src/main/java/com/myapp/core/BadFormatOne.java"],
    });
    const lint = JSON.parse(readFileSync(join(dir, JAVA_LINT_BASELINE), "utf8")) as {
      files: Record<string, Record<string, number>>;
    };
    expect(lint.files["src/main/java/com/myapp/core/WarnIssues.java"]).toEqual({
      "checkstyle:MissingJavadocMethod": 1,
      "errorprone:MissingOverride": 1,
    });

    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "upgrade to 0.5.0");

    const check = run(dir, "0.5.0", KIT_V2, strictRunner, "check");

    expect(check.stdout).toContain("passed   loosening guard");
    expect(check).toMatchObject({ exitCode: 0 });
  });

  it("lists NullAway findings, which no baseline can hold, instead of claiming nothing was found", () => {
    const dir = adoptedOnMain();
    const nullAwayLines = CAPTURED.compile.failWarningsMode.stdout
      .split("\n")
      .filter((line) => line.includes("[NullAway]"));
    const nullAwayRunner: ProcessRunner = {
      run(command, args, cwd) {
        const result = quietRunner.run(command, args, cwd);
        if (!args.includes("test-compile")) return result;
        const found = nullAwayLines.join("\n").replaceAll("<project>", cwd);
        return { ...result, stdout: `${result.stdout}\n${found}\n` };
      },
    };

    const result = run(dir, "0.5.0", KIT_V2, nullAwayRunner, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).not.toContain("Changed baseline files:");
    expect(result.stdout).toContain("No baseline grew.");
    expect(result.stdout).not.toContain("finds no new violations");
    expect(result.stdout).toContain("2 violations that are never baselined");
    expect(result.stdout).toMatch(/^ {2}src\/main\/java\/\S+\.java:\[\d+,\d+\] \[NullAway\] \S/m);
    expect(result.stdout).toContain("on a separate branch");
    expect(existsSync(join(dir, JAVA_LINT_BASELINE))).toBe(false);

    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "upgrade to 0.5.0");
    const check = run(dir, "0.5.0", KIT_V2, nullAwayRunner, "check");
    expect(check.exitCode).toBe(1);
    expect(check.stdout).toContain("2 [NullAway] diagnostics found (never baselined)");
  });

  it("fails the loosening guard when the same upgrade comes with a source change", () => {
    const dir = adoptedOnMain();
    const upgraded = run(dir, "0.5.0", KIT_V2, strictRunner, "upgrade");
    expect(upgraded.exitCode).toBe(0);
    write(dir, {
      "src/main/java/com/myapp/core/BadFormatOne.java":
        "package com.myapp.core;\n// edited\npublic class BadFormatOne{}\n",
    });
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "upgrade and edit source");

    const check = run(dir, "0.5.0", KIT_V2, strictRunner, "check");

    expect(check.exitCode).toBe(1);
    expect(check.stdout).toContain("FAILED   loosening guard");
  });

  it("restores a hand-edited marked pom region and lists it", () => {
    const dir = adoptedOnMain();
    const edited = readFileSync(join(dir, "pom.xml"), "utf8").replace(
      "<maxLineLength>100</maxLineLength>",
      "<maxLineLength>160</maxLineLength>\n<!-- hand edit -->",
    );
    writeFileSync(join(dir, "pom.xml"), edited);
    sh(dir, "git", "add", "pom.xml");
    sh(dir, "git", "commit", "-q", "-m", "hand-edit marked region");

    // Even upgrading with the same kit version restores the hand-edited marked region.
    const result = run(dir, "0.4.0", KIT_V1, quietRunner, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).toContain("  pom.xml (numenor profile)");
    const restored = readFileSync(join(dir, "pom.xml"), "utf8");
    expect(restored).not.toContain("<!-- hand edit -->");
    expect(restored).toContain("<maxLineLength>100</maxLineLength>");
    expect(pomProfileMatches(restored, renderPomProfile(KIT_V1))).toBe(true);
  });

  it("runs right after the new kit version was installed, before that is committed", () => {
    const dir = adoptedOnMain();
    installKit(dir, "0.4.0");
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "install the kit");
    installKit(dir, "0.5.0");

    const result = run(dir, "0.5.0", KIT_V2, strictRunner, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(readFileSync(join(dir, ".numenor/README.md"), "utf8")).toContain("Númenor 0.5.0");
    expect(readFileSync(join(dir, "package.json"), "utf8")).toContain('numenor": "0.5.0"');

    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "upgrade with kit install");
    const check = run(dir, "0.5.0", KIT_V2, strictRunner, "check");
    expect(check.stdout).toContain("passed   loosening guard");
    expect(check).toMatchObject({ exitCode: 0 });
  });

  it("upgrades a tab-indented fixture project pinned to an older kit while preserving tabs and comments", () => {
    const dir = mkdtempSync(join(tmpdir(), "numenor-upgrade-java-tabs-"));
    temps.push(dir);
    cpSync(join(repoRoot, "test/fixtures/java/projects/tab-comments-pom"), dir, {
      recursive: true,
    });
    write(dir, {
      ".gitignore": "target/\nnode_modules/\n",
      "package.json": `${JSON.stringify({ name: "myapp-tabs", private: true, scripts: { check: "numenor check" } }, null, 2)}\n`,
      "numenor.json": `${JSON.stringify({ version: 1, language: "java", pattern: "hexagonal", package: "com.myapp", buildTool: "maven", baseBranch: "main", legacyModules: [] }, null, 2)}\n`,
      ".numenor/README.md":
        "# Númenor\n\nThis folder is managed by Númenor 0.3.9. Do not edit it.\n",
      ".numenor/versions.json": '{"com.puppycrawl.tools:checkstyle": "13.0.0"}\n',
      ".numenor/obsolete.txt": "old kit file\n",
    });
    sh(dir, "git", "init", "-q", "-b", "main");
    sh(dir, "git", "config", "user.email", "t@example.com");
    sh(dir, "git", "config", "user.name", "t");
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "adopted on older kit");
    sh(dir, "git", "checkout", "-q", "-b", "upgrade");

    const result = run(dir, "0.4.0", KIT_V1, quietRunner, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).toContain("  .numenor/obsolete.txt (removed)");
    expect(result.stdout).toContain("  pom.xml (numenor profile)");
    expect(existsSync(join(dir, ".numenor/obsolete.txt"))).toBe(false);

    const pom = readFileSync(join(dir, "pom.xml"), "utf8");
    expect(pomProfileMatches(pom, renderPomProfile(KIT_V1))).toBe(true);
    expect(pom).toContain("\t\t<profile>");
    expect(pom).toContain("<!-- Leading comment before project -->");
    expect(pom).toContain("<!-- Commented-out profiles block");
    expect(pom).toContain("<!-- Comment after </project> -->");

    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "upgrade to 0.4.0");
    const check = run(dir, "0.4.0", KIT_V1, quietRunner, "check");
    expect(check.stdout).toContain("passed   loosening guard");
    expect(check).toMatchObject({ exitCode: 0 });
  });

  it("reports already up to date and leaves the working tree clean when re-run on the same kit", () => {
    const dir = adoptedOnMain();
    const result = run(dir, "0.4.0", KIT_V1, quietRunner, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).toContain("  (none: already up to date)");
    expect(result.stdout).not.toContain("Changed baseline files:");
    expect(result.stdout).toContain("no baseline grew");
    expect(sh(dir, "git", "status", "--porcelain", "--untracked-files=all")).toBe("");
  });

  it("reports a Maven failure clearly after rewriting kit files and still cleans up the arch test class", () => {
    const dir = adoptedOnMain();
    const failingCompile: ProcessRunner = {
      run(command, args, cwd) {
        if (args.includes("test-compile")) {
          write(cwd, { "target/test-classes/com/myapp/NumenorArchitectureTest.class": "compiled" });
          return { exitCode: 1, stdout: "", stderr: "COMPILATION ERROR" };
        }
        return quietRunner.run(command, args, cwd);
      },
    };

    const result = run(dir, "0.5.0", KIT_V2, failingCompile, "upgrade");

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("the kit-owned files were rewritten");
    expect(result.stderr).toContain("COMPILATION ERROR");
    expect(
      existsSync(join(dir, "target/test-classes/com/myapp/NumenorArchitectureTest.class")),
    ).toBe(false);
  });

  it("refuses with uncommitted changes to tracked files without modifying kit files", () => {
    const dir = adoptedOnMain();
    write(dir, {
      "src/main/java/com/myapp/core/BadFormatOne.java":
        "package com.myapp.core;\npublic class BadFormatOne { int x; }\n",
    });

    const result = run(dir, "0.5.0", KIT_V2, quietRunner, "upgrade");

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("uncommitted");
    expect(readFileSync(join(dir, ".numenor/README.md"), "utf8")).toContain("Númenor 0.4.0");
  });

  it("refuses without rewriting .numenor/ when pom.xml has no marked region", () => {
    const dir = adoptedOnMain();
    writeFileSync(join(dir, "pom.xml"), SIMPLE_POM);
    sh(dir, "git", "add", "pom.xml");
    sh(dir, "git", "commit", "-q", "-m", "remove markers");

    const result = run(dir, "0.5.0", KIT_V2, quietRunner, "upgrade");

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("marked region");
    expect(readFileSync(join(dir, ".numenor/README.md"), "utf8")).toContain("Númenor 0.4.0");
  });

  it("works in a subfolder project with ./mvnw and keeps the upgrade branch upgrade-only", () => {
    const commands: string[] = [];
    const spy: ProcessRunner = {
      run(command, args, cwd) {
        commands.push(command);
        return strictRunner.run(command, args, cwd);
      },
    };
    const project = adoptedOnMain({ mvnw: "#!/bin/sh\n" }, "service");
    const result = run(project, "0.5.0", KIT_V2, spy, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(commands.every((cmd) => cmd === "./mvnw")).toBe(true);

    sh(dirname(project), "git", "add", "-A");
    sh(dirname(project), "git", "commit", "-q", "-m", "upgrade service");

    const check = run(project, "0.5.0", KIT_V2, strictRunner, "check");
    expect(check.stdout).toContain("passed   loosening guard");
    expect(check).toMatchObject({ exitCode: 0 });
  });
});
