import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ProcessRunner, RunResult } from "../src/core/ports.ts";
import { nodeFileSystem } from "../src/adapters/filesystem.ts";
import { nodeGit } from "../src/adapters/git.ts";
import { CHECK_LOG_PATH } from "../src/core/check-log.ts";
import { recordWrites } from "../src/core/init-undo.ts";
import { initFolder } from "../src/core/project-folder.ts";
import { main } from "../src/entrypoints/main.ts";

const temps: string[] = [];
const repoRoot = new URL("..", import.meta.url).pathname;
const CAPTURED = JSON.parse(
  readFileSync(join(repoRoot, "test/fixtures/java/captured/java-tools.json"), "utf8"),
) as { dependencyTree: { boot3: { stdout: string } } };

const MVN_VERSION = [
  "Apache Maven 3.10.0 (c43a36b8d67be7e0805a411bc0898af1a51f5472)",
  "Java version: 21.0.13.0.3, vendor: Arch Linux, runtime: /usr/lib/jvm/java-21-openjdk",
  "",
].join("\n");

const POM = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
    <modelVersion>4.0.0</modelVersion>
    <groupId>com.myapp</groupId>
    <artifactId>myapp</artifactId>
    <version>0.1.0-SNAPSHOT</version>
</project>
`;

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function sh(cwd: string, command: string, ...args: string[]): string {
  const run = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`${command} ${args.join(" ")}: ${run.stderr}`);
  return run.stdout;
}

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "numenor-undo-"));
  temps.push(dir);
  sh(dir, "git", "init", "-q", "-b", "main");
  sh(dir, "git", "config", "user.email", "t@example.com");
  sh(dir, "git", "config", "user.name", "t");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "--allow-empty", "-m", "start");
  return dir;
}

function status(dir: string): string {
  return sh(dir, "git", "status", "--porcelain", "--untracked-files=all");
}

/** Runs the undo commands the refusal printed, in the folder `init` ran in. */
function undo(dir: string, stderr: string): void {
  const commands = stderr
    .split("\n")
    .filter((line) => line.startsWith("  git restore") || line.startsWith("  rm -r"));
  expect(commands.length).toBeGreaterThan(0);
  for (const command of commands) sh(dir, "sh", "-c", command);
}

function javaRunner(failBaselines: boolean): ProcessRunner {
  return {
    run(_command, args): RunResult {
      if (args.includes("--version")) return { exitCode: 0, stdout: MVN_VERSION, stderr: "" };
      if (args.includes("dependency:tree")) {
        return { exitCode: 0, stdout: CAPTURED.dependencyTree.boot3.stdout, stderr: "" };
      }
      if (failBaselines && args.includes("test-compile")) {
        return { exitCode: 1, stdout: "[ERROR] boom\n", stderr: "" };
      }
      return { exitCode: 0, stdout: "", stderr: "" };
    },
  };
}

const JAVA = ["init", "--java", "--pattern", "hexagonal", "--package", "com.myapp"];

describe("a failed init says how to undo it", () => {
  it("Java: undoes a failed baselines step, in a folder and for the root guidance file", () => {
    const dir = repo({
      "README.md": "monorepo\n",
      "service/pom.xml": POM,
      "service/src/main/java/com/myapp/App.java": "package com.myapp;\npublic class App {}\n",
    });
    const folder = join(dir, "service");
    const result = main(JAVA, {
      version: "0.4.0",
      cwd: folder,
      ports: { runner: javaRunner(true) },
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("baselines could not be recorded");
    expect(result.stderr).toContain("git restore -- pom.xml");
    expect(result.stderr).toMatch(/rm -r -- .*\.numenor/);
    undo(folder, result.stderr);
    expect(status(dir)).toBe("");
  });

  it("Java: a refusal before anything is written prints no undo", () => {
    const dir = repo({ "pom.xml": POM });
    const noJspecify = "[INFO] \\- org.junit.jupiter:junit-jupiter-api:jar:5.12.2:test\n";
    const runner: ProcessRunner = {
      run: (command, args, cwd) =>
        args.includes("dependency:tree")
          ? { exitCode: 0, stdout: noJspecify, stderr: "" }
          : javaRunner(false).run(command, args, cwd),
    };
    const result = main(JAVA, { version: "0.4.0", cwd: dir, ports: { runner } });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("jspecify");
    expect(result.stderr).not.toContain("git restore");
    expect(result.stderr).not.toContain("rm -r");
  });

  it("Python: undoes a failed uv lock", () => {
    const dir = repo({ ".gitignore": "dist\n", "script.py": "print('hi')\n" });
    const runner: ProcessRunner = {
      run: (_command, args) =>
        args[0] === "lock"
          ? { exitCode: 1, stdout: "", stderr: "no network\n" }
          : { exitCode: 0, stdout: args[0] === "python" ? "3.13.1\n" : "uv 0.0.0\n", stderr: "" },
    };
    const result = main(["init", "--python", "--pattern", "hexagonal", "--package", "myapp"], {
      version: "0.0.0",
      cwd: dir,
      ports: { runner },
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("`uv lock` failed");
    expect(result.stderr).toContain("rm -r -- pyproject.toml");
    undo(dir, result.stderr);
    expect(status(dir)).toBe("");
  });

  it("TypeScript: undoes a failed npm install", () => {
    const dir = repo({
      ".gitignore": "node_modules/\n",
      "package.json": `${JSON.stringify({ name: "myapp", devDependencies: { typescript: "^6.0.3" } })}\n`,
      "node_modules/typescript/package.json": JSON.stringify({ version: "6.0.3" }),
      "src/index.ts": "export const answer = 42;\n",
    });
    const runner: ProcessRunner = {
      run: () => ({ exitCode: 1, stdout: "", stderr: "npm ERR! offline\n" }),
    };
    const result = main(["init", "--typescript", "--pattern", "hexagonal"], {
      version: "0.0.0",
      cwd: dir,
      ports: { runner },
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("`npm install` failed");
    expect(result.stderr).toContain("git restore -- package.json");
    undo(dir, result.stderr);
    expect(status(dir)).toBe("");
  });

  it("includes files outside a subfolder project, such as the root guidance file", () => {
    const dir = repo({ "CLAUDE.md": "# Guidance\n", "service/pom.xml": POM });
    const folder = join(dir, "service");
    const ports = {
      fs: nodeFileSystem,
      git: nodeGit,
      runner: javaRunner(false),
      output: { isTerminal: false, write: () => undefined, writeError: () => undefined },
      clock: { now: () => 0 },
      kit: () => {
        throw new Error("unused");
      },
      languages: {},
    };
    const location = initFolder(ports, folder);
    if (location === undefined) throw new Error("not in a repository");
    const recorder = recordWrites(ports, location);

    recorder.ports.fs.writeText(join(dir, "CLAUDE.md"), "# Guidance\n\n## Coding standards\n");
    recorder.ports.fs.writeText(join(folder, "pom.xml"), `${POM}\n`);
    recorder.ports.fs.writeText(join(folder, "docs/adr/0001-adopt.md"), "# Adopt\n");
    recorder.ports.fs.writeText(join(folder, "docs/coding-standards.md"), "# Standards\n");

    const commands = recorder.commands();
    expect(commands).toContain("git restore -- ../CLAUDE.md pom.xml");
    expect(commands).toContain("rm -r -- docs");
    undo(folder, commands);
    expect(status(dir)).toBe("");
  });

  it("excludes writes through unwrapped ports (such as the check log) from written files and undo", () => {
    const dir = repo({ ".gitignore": "node_modules/\n", "pom.xml": POM });
    const ports = {
      fs: nodeFileSystem,
      git: nodeGit,
      runner: javaRunner(false),
      output: { isTerminal: false, write: () => undefined, writeError: () => undefined },
      clock: { now: () => 0 },
      kit: () => {
        throw new Error("unused");
      },
      languages: {},
    };
    const location = initFolder(ports, dir);
    if (location === undefined) throw new Error("not in a repository");
    const recorder = recordWrites(ports, location);

    recorder.ports.fs.writeText(join(dir, "pom.xml"), `${POM}\n`);
    recorder.unwrapped.fs.writeText(join(dir, CHECK_LOG_PATH), "check output\n");

    expect(recorder.written()).toEqual([join(dir, "pom.xml")]);
    const commands = recorder.commands();
    expect(commands).toContain("git restore -- pom.xml");
    expect(commands).not.toContain("node_modules");
    expect(commands).not.toContain("check.log");
    undo(dir, commands);
    expect(existsSync(join(dir, CHECK_LOG_PATH))).toBe(true);
    expect(status(dir)).toBe("");
  });
});
