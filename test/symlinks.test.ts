import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ProcessRunner } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";

const INIT = ["init", "--python", "--pattern", "hexagonal", "--package", "myapp"];
const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function sh(cwd: string, command: string, ...args: string[]): void {
  const run = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`${command} ${args.join(" ")}: ${run.stderr}`);
}

function write(dir: string, path: string, text: string): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}

const TYPE_RANGE = { start: { line: 2, character: 4 }, end: { line: 2, character: 9 } };

/**
 * Plays the tools as they behave on a symlink: each violation of the root script is reported
 * under the link's path and under the target's. `state.fixed` switches the script's violations off.
 */
function symlinkRunner(state: { fixed: boolean }): ProcessRunner {
  return {
    run(command, args, cwd) {
      const done = (stdout: string, exitCode = 0) => ({ exitCode, stdout, stderr: "" });
      const paths = [join(cwd, "myapp/link.py"), join(cwd, "tool.py")];
      const line = args.join(" ");
      if (command !== "uv" || args[0] === "--version") return done("uv 0.9.0\n");
      if (args[0] === "python") return done("3.13.1\n");
      if (state.fixed) {
        if (line.includes("--outputjson")) return done('{"generalDiagnostics":[]}');
        if (line.includes("--output-format json")) return done("[]");
        return done("");
      }
      if (line.includes("--writebaseline")) {
        const entry = {
          code: "reportUnknownVariableType",
          range: { startColumn: 4, endColumn: 9, lineCount: 1 },
        };
        write(
          cwd,
          ".basedpyright/baseline.json",
          JSON.stringify({ files: { "./myapp/link.py": [entry], "./tool.py": [entry] } }),
        );
        return done("");
      }
      if (line.includes("--outputjson")) {
        const generalDiagnostics = paths.map((file) => ({
          file,
          rule: "reportUnknownVariableType",
          severity: "error",
          range: TYPE_RANGE,
        }));
        return done(JSON.stringify({ generalDiagnostics }), 1);
      }
      if (line.includes("format --check") && line.includes("--output-format json")) {
        return done(
          JSON.stringify(paths.map((filename) => ({ code: "unformatted", filename }))),
          1,
        );
      }
      if (line.includes("--output-format json")) {
        return done(JSON.stringify(paths.map((filename) => ({ code: "F401", filename }))), 1);
      }
      return done("");
    },
  };
}

function project(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "numenor-symlink-")));
  temps.push(dir);
  write(dir, "pyproject.toml", '[project]\nname = "myapp"\nversion = "0.1.0"\n');
  write(dir, "myapp/__init__.py", "");
  write(dir, "tool.py", "import os\nx =  1\n");
  symlinkSync("../tool.py", join(dir, "myapp/link.py"));
  sh(dir, "git", "init", "-q", "-b", "main");
  sh(dir, "git", "config", "user.email", "t@example.com");
  sh(dir, "git", "config", "user.name", "t");
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", "start");
  return dir;
}

describe("a symlinked file", () => {
  it("is held under both paths, as the tools report it, and counted once in the debt report", () => {
    const dir = project();
    const state = { fixed: false };
    const ports = { runner: symlinkRunner(state) };
    const run = (...args: string[]) => main(args, { version: "0.1.2", cwd: dir, ports });

    const init = run(...INIT);
    expect(init.stderr).toBe("");
    expect(init.exitCode).toBe(0);
    const pyproject = readFileSync(join(dir, "pyproject.toml"), "utf8");
    expect(pyproject).toContain('"tool.py" = ["F401"]');
    expect(pyproject).toContain('"myapp/link.py" = ["F401"]');

    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "adopt");
    const checked = run("check");
    expect(checked.exitCode).toBe(0);

    const report = run("baseline", "--report").stdout;
    expect(report).not.toMatch(/^myapp\/link\.py/m);
    expect(report).toMatch(/^tool\.py \(\d+, also reached as myapp\/link\.py\)$/m);
    expect(report).toContain("  format: 1\n");
    expect(report).toContain("  lint: 1\n");
    expect(report).toContain("  types: 1\n");

    state.fixed = true;
    const stale = run("check");
    expect(stale.exitCode).toBe(1);
    expect(stale.stdout).toContain("tool.py");
    const shrink = run("baseline", "--shrink");
    expect(shrink.exitCode).toBe(0);
    expect(shrink.stdout).toContain("tool.py");
    const after = run("baseline", "--report").stdout;
    expect(after).toContain("  lint: 0\n");
    expect(after).toContain("tool.py (1, also reached as myapp/link.py)");
  });
});
