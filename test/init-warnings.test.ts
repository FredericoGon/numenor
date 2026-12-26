import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ProcessRunner, RunResult } from "../src/core/ports.ts";
import { withWarnings } from "../src/core/ignored-files.ts";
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

describe("init warns about ignored files and files outside the project", () => {
  it("names an ignored file of the project", () => {
    const dir = repo({ "pom.xml": POM });
    writeFileSync(join(dir, ".git/info/exclude"), "pom.xml\n!numenor.json\n");
    sh(dir, "git", "rm", "-q", "--cached", "pom.xml");
    sh(dir, "git", "commit", "-q", "-m", "untrack pom");
    const result = main(JAVA, { version: "0.4.0", cwd: dir, ports: { runner: javaRunner(false) } });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Warning: pom.xml is ignored by git");
    expect(result.stdout).toContain("git add -f");
    expect(result.stdout).not.toContain("Warning: numenor.json");
    expect(result.stdout.indexOf("Warning: pom.xml")).toBeLessThan(
      result.stdout.indexOf("Next: review"),
    );
  });

  it("names an ignored root guidance file and lists the files outside the folder", () => {
    const dir = repo({
      "README.md": "monorepo\n",
      "CLAUDE.md": "# Root\n",
      "service/pom.xml": POM,
    });
    writeFileSync(join(dir, ".git/info/exclude"), "CLAUDE.md\n");
    sh(dir, "git", "rm", "-q", "--cached", "CLAUDE.md");
    sh(dir, "git", "commit", "-q", "-m", "untrack guidance");
    const folder = join(dir, "service");
    const result = main(JAVA, {
      version: "0.4.0",
      cwd: folder,
      ports: { runner: javaRunner(false) },
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Warning: ../CLAUDE.md is ignored by git");
    expect(result.stdout).toContain("Files written outside the project folder: ../CLAUDE.md");
  });

  it("prints no warning when nothing is ignored", () => {
    const dir = repo({ "pom.xml": POM });
    const result = main(JAVA, { version: "0.4.0", cwd: dir, ports: { runner: javaRunner(false) } });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toContain("Warning:");
    expect(result.stdout).not.toContain("outside the project folder");
  });

  it("does not warn about the check log when git ignores node_modules/", () => {
    const dir = repo({ ".gitignore": "node_modules/\n", "pom.xml": POM });
    const result = main(JAVA, { version: "0.4.0", cwd: dir, ports: { runner: javaRunner(false) } });

    expect(result.exitCode).toBe(0);
    expect(existsSync(join(dir, "node_modules/.cache/numenor/check.log"))).toBe(true);
    expect(result.stdout).not.toContain("Warning:");
    expect(result.stdout).not.toContain("check.log is ignored");
  });
});

describe("upgrade warns about the ignored files it writes", () => {
  it("adds the warning before the closing line of the report", () => {
    const stdout = "Rewrote:\n  a\n\nNext: review the changes.\n";
    expect(withWarnings(stdout, ["Warning: a is ignored by git"])).toBe(
      "Rewrote:\n  a\n\nWarning: a is ignored by git\n\nNext: review the changes.\n",
    );
    expect(withWarnings(stdout, [])).toBe(stdout);
  });
});
