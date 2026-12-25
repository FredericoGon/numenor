import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ProcessRunner, RunResult } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";

interface Replay {
  readonly pass: RunResult;
  readonly fail: RunResult;
}
const TOOLS = JSON.parse(
  readFileSync(join(import.meta.dirname, "fixtures/typescript-tools.json"), "utf8"),
) as Record<string, Replay>;

const STEPS = ["prettier", "eslint", "tsc", "depcruise", "npm test"] as const;
type Step = (typeof STEPS)[number];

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

function stepOf(command: string, args: readonly string[]): Step | undefined {
  if (command === "npm" && args[0] === "test") return "npm test";
  return STEPS.find((step) => command === "npx" && args.includes(step));
}

/** Replays the recorded output of each tool; `failing` names the steps that fail. */
function replay(failing: readonly Step[], calls: string[] = []): ProcessRunner {
  return {
    run(command, args, cwd) {
      calls.push(`${command} ${args.join(" ")}`);
      const step = stepOf(command, args);
      if (step === undefined) return { exitCode: 0, stdout: "", stderr: "" };
      if (args.includes("--list-different")) {
        const listing = failing.includes(step) ? "src/core/ugly.ts\n" : "";
        return { exitCode: listing === "" ? 0 : 1, stdout: listing, stderr: "" };
      }
      const found = TOOLS[step]?.[failing.includes(step) ? "fail" : "pass"];
      if (found === undefined) throw new Error(`no recorded output for ${step}`);
      return {
        ...found,
        stdout: found.stdout.replaceAll("<project>", cwd),
        stderr: found.stderr.replaceAll("<project>", cwd),
      };
    },
  };
}

/** A TypeScript project adopted through `init`, committed on main, then on a feature branch. */
function adopted(
  extra: Record<string, string> = {},
  scripts: Record<string, string> = { test: "vitest run" },
) {
  const dir = mkdtempSync(join(tmpdir(), "numenor-check-ts-"));
  temps.push(dir);
  sh(dir, "git", "init", "-q", "-b", "main");
  sh(dir, "git", "config", "user.email", "t@example.com");
  sh(dir, "git", "config", "user.name", "t");
  write(dir, {
    ".gitignore": "node_modules/\n",
    "package.json": `${JSON.stringify({ name: "myapp", private: true, scripts, devDependencies: { typescript: "^6.0.3" } }, null, 2)}\n`,
    "node_modules/typescript/package.json": JSON.stringify({ version: "6.0.3" }),
    "src/index.ts": "export const answer = 42;\n",
    ...extra,
  });
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", "start");
  const init = main(["init", "--typescript", "--pattern", "hexagonal"], {
    version: "0.0.0",
    cwd: dir,
    ports: { runner: replay([]) },
  });
  expect(init.exitCode).toBe(0);
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", "adopt");
  return { dir, init };
}

function check(dir: string, failing: readonly Step[] = [], calls: string[] = []) {
  return main(["check"], { version: "0.0.0", cwd: dir, ports: { runner: replay(failing, calls) } });
}

function checkLog(dir: string): string {
  return readFileSync(join(dir, "node_modules/.cache/numenor/check.log"), "utf8");
}

describe("numenor check on a TypeScript project", () => {
  it("reports a step skipped for lack of a test script as skipped, not passed", () => {
    const { dir } = adopted({}, {});
    const calls: string[] = [];

    const result = check(dir, [], calls);

    expect(result.exitCode).toBe(0);
    expect(calls).not.toContain("npm test");
    expect(result.stdout).toContain("skipped  npm test (package.json has no `test` script)");
    expect(result.stdout).toContain('skipped  loosening guard (on base branch "main")');
    expect(result.stdout).toContain("All 9 steps passed, 2 skipped.");
  });

  it("runs the TypeScript tools in order, writes each command to the check log, and passes", () => {
    const { dir } = adopted();
    const calls: string[] = [];

    const result = check(dir, [], calls);

    expect(result.exitCode).toBe(0);
    expect(calls).toEqual([
      "npx --no-install prettier --check .",
      "npx --no-install eslint . --pass-on-unpruned-suppressions",
      "npx --no-install tsc --noEmit --pretty false -p .numenor/tsconfig.json",
      "npx --no-install depcruise src",
      "npm test",
    ]);
    expect(checkLog(dir)).toContain("$ npx --no-install tsc --noEmit --pretty false");
    expect(result.stdout).toContain("All 10 steps passed, 1 skipped.");
    expect(result.stdout).toMatch(/passed {3}module placement/);
    expect(result.stdout).not.toMatch(/ruff|basedpyright|lint-imports|pytest|uv /);
  });

  it.each([
    ["prettier", "prettier --check"],
    ["eslint", "eslint"],
    ["tsc", "tsc --noEmit"],
    ["depcruise", "depcruise"],
    ["npm test", "npm test"],
  ] as const)("a failing %s fails its own step only", (step, name) => {
    const { dir } = adopted();

    const result = check(dir, [step]);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(new RegExp(`FAILED {3}${name}`));
    expect(result.stdout).toContain(`  ${name} (`);
    expect(result.stdout).toContain("1 of 11 steps failed, 1 skipped.");
  });

  it("fails module placement for a new file outside the layers, with its path", () => {
    const { dir } = adopted();
    write(dir, { "src/new.ts": "export {};\n" });

    const result = check(dir);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("New files outside src/{core,adapters,entrypoints}:");
    expect(result.stdout).toContain("  src/new.ts");
    expect(result.stdout).toContain("1 of 11 steps failed, 1 skipped.");
  });

  it("fails module placement for a legacy file that no longer exists", () => {
    const { dir } = adopted();
    rmSync(join(dir, "src/index.ts"));

    const result = check(dir);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("These legacy modules no longer exist:");
  });

  it("fails the integrity step when a file of .numenor/ was edited", () => {
    const { dir } = adopted();
    write(dir, { ".numenor/tsconfig.json": "{}\n" });

    const result = check(dir);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(".numenor/tsconfig.json");
  });

  it("passes a project without a test script", () => {
    const { dir } = adopted({}, {});
    const calls: string[] = [];

    const result = check(dir, [], calls);

    expect(result.exitCode).toBe(0);
    expect(calls).not.toContain("npm test");
  });

  it("works from a project in a subfolder", () => {
    const dir = mkdtempSync(join(tmpdir(), "numenor-check-ts-"));
    temps.push(dir);
    sh(dir, "git", "init", "-q", "-b", "main");
    sh(dir, "git", "config", "user.email", "t@example.com");
    sh(dir, "git", "config", "user.name", "t");
    write(dir, {
      "app/.gitignore": "node_modules/\n",
      "app/package.json": `${JSON.stringify({ name: "myapp", devDependencies: { typescript: "^6.0.3" } })}\n`,
      "app/node_modules/typescript/package.json": JSON.stringify({ version: "6.0.3" }),
      "app/src/index.ts": "export {};\n",
    });
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "start");
    const app = join(dir, "app");
    main(["init", "--typescript", "--pattern", "hexagonal"], {
      version: "0.0.0",
      cwd: app,
      ports: { runner: replay([]) },
    });

    expect(check(app).exitCode).toBe(0);
  });

  it("init runs the check at the end: a pass is reported, a failure warns", () => {
    const { init } = adopted();
    expect(init.stdout).toContain("The check passed: all 10 steps");

    const dir = mkdtempSync(join(tmpdir(), "numenor-check-ts-"));
    temps.push(dir);
    sh(dir, "git", "init", "-q", "-b", "main");
    sh(dir, "git", "config", "user.email", "t@example.com");
    sh(dir, "git", "config", "user.name", "t");
    write(dir, {
      "package.json": `${JSON.stringify({ name: "myapp", devDependencies: { typescript: "^6.0.3" } })}\n`,
      "node_modules/typescript/package.json": JSON.stringify({ version: "6.0.3" }),
      ".gitignore": "node_modules/\n",
    });
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "start");
    const result = main(["init", "--typescript", "--pattern", "hexagonal"], {
      version: "0.0.0",
      cwd: dir,
      ports: { runner: replay(["eslint", "tsc"]) },
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("WARNING: the check fails right after adoption");
    expect(result.stdout).toContain("eslint (exit code 1)");
  });
});
