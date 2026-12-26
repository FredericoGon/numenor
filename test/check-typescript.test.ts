import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ProcessRunner, RunResult } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";

interface EslintPruneReplay extends RunResult {
  readonly pruned: string;
}

interface Replay {
  readonly pass: RunResult;
  readonly fail: RunResult;
  readonly failMulti?: RunResult;
  readonly failNoFile?: RunResult;
  readonly pruneWithNewViolation?: EslintPruneReplay;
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
      // The recorded errors are type errors, which tsc leaves out when it only parses.
      if (step === undefined || args.includes("--noCheck"))
        return { exitCode: 0, stdout: "", stderr: "" };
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

  it("does not call the type baseline stale when tsc finds no config, and shrink leaves it", () => {
    const types = `${JSON.stringify({ files: { "src/core/bad.ts": { TS2322: 1 } } }, null, 2)}\n`;
    const { dir } = adopted();
    write(dir, { ".numenor-baseline/types.json": types });
    rmSync(join(dir, ".numenor/tsconfig.json"));
    const { missingKitConfig } = JSON.parse(
      readFileSync(join(import.meta.dirname, "fixtures/tsc-config-errors.json"), "utf8"),
    ) as { missingKitConfig: RunResult };
    const base = replay([]);
    const runner: ProcessRunner = {
      run: (command, args, cwd) =>
        args.includes("tsc") ? missingKitConfig : base.run(command, args, cwd),
    };
    const options = { version: "0.0.0", cwd: dir, ports: { runner } };

    const checked = main(["check"], options);
    expect(checked.exitCode).toBe(1);
    expect(checked.stdout).toContain(
      "  type baseline has no stale entries (could not be measured)",
    );
    expect(checked.stdout).toContain("error TS5058: The specified path does not exist");
    expect(checked.stdout).not.toContain("numenor baseline --shrink");

    const shrunk = main(["baseline", "--shrink"], options);
    expect(shrunk.exitCode).toBe(1);
    expect(shrunk.stderr).toContain("error TS5058: The specified path does not exist");
    expect(readFileSync(join(dir, ".numenor-baseline/types.json"), "utf8")).toBe(types);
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
    const log = checkLog(dir);
    expect(log).toContain("$ npx --no-install eslint . --pass-on-unpruned-suppressions\n");
    expect(log).toContain("$ npx --no-install tsc --noEmit --pretty false");
    const testsDone = log.indexOf("passed   npm test");
    const lintDone = log.indexOf("passed   lint baseline has no stale entries");
    expect(log.slice(testsDone, lintDone)).not.toContain("$ ");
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

  it("runs the exact commands with baselines, times each baseline step, and logs only the baseline runs it starts", () => {
    const { dir } = adopted();
    write(dir, {
      "eslint-suppressions.json":
        '{\n  "src/core/old.js": {\n    "no-var": {\n      "count": 1\n    }\n  }\n}\n',
      ".prettierignore": [
        "eslint-suppressions.json",
        "# >>> numenor baseline (managed by numenor: `numenor baseline --shrink`)",
        "src/core/ugly.ts",
        "# <<< numenor baseline",
        "",
      ].join("\n"),
      ".numenor-baseline/types.json": `${JSON.stringify({ files: { "src/core/bad.ts": { TS2322: 1 } } }, null, 2)}\n`,
    });
    const calls: string[] = [];
    let now = 0;
    const base = replay(["tsc"]);
    const runner: ProcessRunner = {
      run(command, args, cwd) {
        const line = `${command} ${args.join(" ")}`;
        calls.push(line);
        if (args.includes("--prune-suppressions")) {
          now += 300;
          return { exitCode: 0, stdout: "eslint prune stdout\n", stderr: "" };
        }
        if (args.includes("--list-different")) {
          now += 200;
          return { exitCode: 1, stdout: "src/core/ugly.ts\n", stderr: "" };
        }
        return base.run(command, args, cwd);
      },
    };

    const result = main(["check"], {
      version: "0.0.0",
      cwd: dir,
      ports: { runner, clock: { now: () => now } },
    });

    expect(result.exitCode).toBe(0);
    expect(calls).toEqual([
      "npx --no-install prettier --check .",
      "npx --no-install eslint . --prune-suppressions --suppressions-location eslint-suppressions.pruned.tmp.json",
      "npx --no-install tsc --noEmit --pretty false -p .numenor/tsconfig.json",
      "npx --no-install depcruise src",
      "npm test",
      "npx --no-install prettier --list-different . --ignore-path .gitignore --ignore-path .numenor-prettierignore.tmp",
    ]);
    expect(result.stdout).toContain("passed   eslint (0.3 s)\n");
    expect(result.stdout).toContain("passed   lint baseline has no stale entries (0.0 s)\n");
    expect(result.stdout).toContain("passed   format baseline has no stale entries (0.2 s)\n");
    expect(result.stdout).toContain("passed   type baseline has no stale entries (0.0 s)\n");

    const log = checkLog(dir);
    const prettierDone = log.indexOf("passed   prettier --check (0.0 s)");
    const eslintDone = log.indexOf("passed   eslint (0.3 s)");
    const testsDone = log.indexOf("passed   npm test (0.0 s)");
    const lintDone = log.indexOf("passed   lint baseline has no stale entries (0.0 s)");
    const formatDone = log.indexOf("passed   format baseline has no stale entries (0.2 s)");
    const typeDone = log.indexOf("passed   type baseline has no stale entries (0.0 s)");
    const eslintSection = log.slice(prettierDone, eslintDone);
    const lintSection = log.slice(testsDone, lintDone);
    const formatSection = log.slice(lintDone, formatDone);
    const typeSection = log.slice(formatDone, typeDone);
    expect(eslintSection).toContain(
      "$ npx --no-install eslint . --prune-suppressions --suppressions-location eslint-suppressions.pruned.tmp.json",
    );
    expect(eslintSection).not.toContain("--pass-on-unpruned-suppressions");
    expect(eslintSection).toContain("eslint prune stdout\n");
    // Lint and type baselines reused the eslint and tsc runs, so neither logs a command.
    expect(lintSection).not.toContain("$ ");
    expect(formatSection).toContain(
      "$ npx --no-install prettier --list-different . --ignore-path .gitignore --ignore-path .numenor-prettierignore.tmp",
    );
    expect(formatSection).toContain("src/core/ugly.ts\n");
    expect(typeSection).not.toContain("$ ");
    expect(existsSync(join(dir, "eslint-suppressions.pruned.tmp.json"))).toBe(false);
  });

  it("runs ESLint once to fail on a new violation and a stale entry together, without changing the suppressions file", () => {
    const { dir } = adopted();
    // Non-normalized layout so any accidental rewrite of the project's file is caught byte-for-byte.
    const originalSuppressions =
      '{"src/core/fixed.js":{"no-var":{"count":1}},"src/core/old.js":{"no-var":{"count":1}}}';
    write(dir, { "eslint-suppressions.json": originalSuppressions });

    const fixture = TOOLS.eslint?.pruneWithNewViolation;
    if (fixture === undefined) throw new Error("no recorded eslint.pruneWithNewViolation");

    const calls: string[] = [];
    const base = replay([]);
    let sawCopyContent = "";
    const runner: ProcessRunner = {
      run(command, args, cwd) {
        calls.push(`${command} ${args.join(" ")}`);
        if (args.includes("--prune-suppressions")) {
          const location = join(cwd, args[args.indexOf("--suppressions-location") + 1] ?? "");
          sawCopyContent = readFileSync(location, "utf8");
          writeFileSync(location, fixture.pruned);
          return {
            exitCode: fixture.exitCode,
            stdout: fixture.stdout.replaceAll("<project>", cwd),
            stderr: fixture.stderr.replaceAll("<project>", cwd),
          };
        }
        return base.run(command, args, cwd);
      },
    };

    const result = main(["check"], {
      version: "0.0.0",
      cwd: dir,
      ports: { runner, clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(1);
    expect(sawCopyContent).toBe(originalSuppressions);
    expect(calls).toEqual([
      "npx --no-install prettier --check .",
      "npx --no-install eslint . --prune-suppressions --suppressions-location eslint-suppressions.pruned.tmp.json",
      "npx --no-install tsc --noEmit --pretty false -p .numenor/tsconfig.json",
      "npx --no-install depcruise src",
      "npm test",
    ]);
    expect(result.stdout).toContain("FAILED   eslint (0.0 s)\n");
    expect(result.stdout).toContain("src/core/fresh.js");
    expect(result.stdout).toContain("Unexpected var, use let or const instead  no-var");
    expect(result.stdout).toContain("FAILED   lint baseline has no stale entries (0.0 s)\n");
    expect(result.stdout).toContain("lint baseline: src/core/fixed.js no-var (no violation)");
    expect(result.stdout).toContain("Run `numenor baseline --shrink` to remove them.");
    expect(result.stdout).not.toContain("src/core/old.js");
    expect(result.stdout).toContain("  eslint (exit code 1)");
    expect(result.stdout).toContain("  lint baseline has no stale entries (1 stale)");
    expect(result.stdout).toContain("2 of 11 steps failed, 1 skipped.");
    expect(readFileSync(join(dir, "eslint-suppressions.json"), "utf8")).toBe(originalSuppressions);
    expect(existsSync(join(dir, "eslint-suppressions.pruned.tmp.json"))).toBe(false);

    const log = checkLog(dir);
    expect(log).toContain(
      "$ npx --no-install eslint . --prune-suppressions --suppressions-location eslint-suppressions.pruned.tmp.json\n",
    );
    expect(log).not.toContain("--pass-on-unpruned-suppressions");
  });

  it("isolates a failing baseline tool to its own step in TypeScript and logs the failed run", () => {
    const { dir } = adopted();
    const suppressions =
      '{\n  "src/core/old.js": {\n    "no-var": {\n      "count": 1\n    }\n  }\n}\n';
    write(dir, {
      "eslint-suppressions.json": suppressions,
      ".prettierignore": [
        "eslint-suppressions.json",
        "# >>> numenor baseline (managed by numenor: `numenor baseline --shrink`)",
        "src/core/ugly.ts",
        "# <<< numenor baseline",
        "",
      ].join("\n"),
      ".numenor-baseline/types.json": `${JSON.stringify({ files: { "src/core/bad.ts": { TS2322: 1 } } }, null, 2)}\n`,
    });
    const base = replay(["tsc"]);

    // Case 1: ESLint crashes; lint baseline is unknown, format finds its stale entry and types passes.
    const eslintCrashes: ProcessRunner = {
      run(command, args, cwd) {
        if (args.includes("--prune-suppressions")) {
          return {
            exitCode: 2,
            stdout: "eslint partial output\n",
            stderr: "Oops! Something went wrong! ESLint: 10.17.0\n",
          };
        }
        if (args.includes("--list-different")) {
          return { exitCode: 0, stdout: "", stderr: "" };
        }
        return base.run(command, args, cwd);
      },
    };
    const lintFailed = main(["check"], {
      version: "0.0.0",
      cwd: dir,
      ports: { runner: eslintCrashes, clock: { now: () => 0 } },
    });
    expect(lintFailed.exitCode).toBe(1);
    expect(lintFailed.stdout).toContain("FAILED   eslint (0.0 s)\n");
    expect(lintFailed.stdout).toContain("FAILED   lint baseline has no stale entries (0.0 s)\n");
    expect(lintFailed.stdout).toContain("Oops! Something went wrong! ESLint: 10.17.0");
    expect(lintFailed.stdout).toContain("FAILED   format baseline has no stale entries (0.0 s)\n");
    expect(lintFailed.stdout).toContain("format baseline: src/core/ugly.ts (already formatted)");
    expect(lintFailed.stdout).toContain("numenor baseline --shrink");
    expect(lintFailed.stdout).toContain("passed   type baseline has no stale entries (0.0 s)\n");
    expect(lintFailed.stdout).toContain("  eslint (exit code 2)");
    expect(lintFailed.stdout).toContain(
      "  lint baseline has no stale entries (could not be measured)",
    );
    expect(lintFailed.stdout).toContain("  format baseline has no stale entries (1 stale)");
    expect(lintFailed.stdout).toContain("3 of 11 steps failed, 1 skipped.");
    expect(readFileSync(join(dir, "eslint-suppressions.json"), "utf8")).toBe(suppressions);
    expect(existsSync(join(dir, "eslint-suppressions.pruned.tmp.json"))).toBe(false);

    const log = checkLog(dir);
    const prettierDone = log.indexOf("passed   prettier --check (0.0 s)");
    const eslintDone = log.indexOf("FAILED   eslint (0.0 s)");
    const eslintSection = log.slice(prettierDone, eslintDone);
    expect(eslintSection).toContain(
      "$ npx --no-install eslint . --prune-suppressions --suppressions-location eslint-suppressions.pruned.tmp.json",
    );
    expect(eslintSection).toContain("eslint partial output\n");
    expect(eslintSection).toContain("Oops! Something went wrong! ESLint: 10.17.0\n");

    // Case 2: ESLint cannot be started (null exit code or npx exit code 1 with no stdout);
    // copy is still removed and lint baseline is unknown.
    const eslintMissing: ProcessRunner = {
      run(command, args, cwd) {
        if (args.includes("--prune-suppressions"))
          return { exitCode: null, stdout: "", stderr: "" };
        if (args.includes("--list-different")) {
          return { exitCode: 1, stdout: "src/core/ugly.ts\n", stderr: "" };
        }
        return base.run(command, args, cwd);
      },
    };
    const missingResult = main(["check"], {
      version: "0.0.0",
      cwd: dir,
      ports: { runner: eslintMissing, clock: { now: () => 0 } },
    });
    expect(missingResult.exitCode).toBe(1);
    expect(missingResult.stdout).toContain("  eslint (could not be started)");
    expect(missingResult.stdout).toContain(
      "  lint baseline has no stale entries (could not be measured)",
    );
    expect(missingResult.stdout).toContain("2 of 11 steps failed, 1 skipped.");
    expect(readFileSync(join(dir, "eslint-suppressions.json"), "utf8")).toBe(suppressions);
    expect(existsSync(join(dir, "eslint-suppressions.pruned.tmp.json"))).toBe(false);
    expect(checkLog(dir)).toContain(
      "$ npx --no-install eslint . --prune-suppressions --suppressions-location eslint-suppressions.pruned.tmp.json\n",
    );

    const npxCanceled: ProcessRunner = {
      run(command, args, cwd) {
        if (args.includes("--prune-suppressions")) {
          return {
            exitCode: 1,
            stdout: "",
            stderr:
              'npm error npx canceled due to missing packages and no YES option: ["eslint@10.17.0"]\n',
          };
        }
        if (args.includes("--list-different")) {
          return { exitCode: 1, stdout: "src/core/ugly.ts\n", stderr: "" };
        }
        return base.run(command, args, cwd);
      },
    };
    const npxResult = main(["check"], {
      version: "0.0.0",
      cwd: dir,
      ports: { runner: npxCanceled, clock: { now: () => 0 } },
    });
    expect(npxResult.exitCode).toBe(1);
    expect(npxResult.stdout).toContain("  eslint (exit code 1)");
    expect(npxResult.stdout).toContain(
      "  lint baseline has no stale entries (could not be measured)",
    );
    expect(npxResult.stdout).toContain("npm error npx canceled due to missing packages");
    expect(readFileSync(join(dir, "eslint-suppressions.json"), "utf8")).toBe(suppressions);
    expect(existsSync(join(dir, "eslint-suppressions.pruned.tmp.json"))).toBe(false);

    // Case 3: tsc cannot be started; lint and format still measure and pass, only types is unknown.
    const tscMissing: ProcessRunner = {
      run(command, args, cwd) {
        if (args.includes("tsc")) return { exitCode: null, stdout: "", stderr: "" };
        if (args.includes("--prune-suppressions")) return { exitCode: 0, stdout: "", stderr: "" };
        if (args.includes("--list-different")) {
          return { exitCode: 1, stdout: "src/core/ugly.ts\n", stderr: "" };
        }
        return base.run(command, args, cwd);
      },
    };
    const typesFailed = main(["check"], {
      version: "0.0.0",
      cwd: dir,
      ports: { runner: tscMissing, clock: { now: () => 0 } },
    });
    expect(typesFailed.exitCode).toBe(1);
    expect(typesFailed.stdout).toContain("passed   lint baseline has no stale entries (0.0 s)\n");
    expect(typesFailed.stdout).toContain("passed   format baseline has no stale entries (0.0 s)\n");
    expect(typesFailed.stdout).toContain("FAILED   type baseline has no stale entries (0.0 s)\n");
    expect(typesFailed.stdout).toContain(
      "  type baseline has no stale entries (could not be measured)",
    );
    expect(typesFailed.stdout).toContain("2 of 11 steps failed, 1 skipped.");
  });

  describe("failing tsc step output with a type baseline", () => {
    function tscRun(name: "failMulti" | "failNoFile"): RunResult {
      const found = TOOLS.tsc?.[name];
      if (found === undefined) throw new Error(`no recorded tsc.${name}`);
      return found;
    }

    function runWithTsc(
      dir: string,
      tscResult: RunResult,
      baseline?: Record<string, Record<string, number>>,
    ) {
      if (baseline !== undefined) {
        write(dir, {
          ".numenor-baseline/types.json": `${JSON.stringify({ files: baseline }, null, 2)}\n`,
        });
      }
      const base = replay([]);
      const runner: ProcessRunner = {
        run(command, args, cwd) {
          if (command === "npx" && args.includes("tsc")) return tscResult;
          return base.run(command, args, cwd);
        },
      };
      return main(["check"], {
        version: "0.0.0",
        cwd: dir,
        ports: { runner, clock: { now: () => 0 } },
      });
    }

    it("prints only the uncovered error when another file or code is covered, and logs full output", () => {
      const { dir } = adopted();
      const tsc = tscRun("failMulti");

      const result = runWithTsc(dir, tsc, {
        "src/core/bad.ts": { TS2322: 3 },
        "src/core/covered.ts": { TS2322: 1, TS2375: 1 },
      });

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toContain(
        [
          "FAILED   tsc --noEmit (0.0 s)",
          "tsc --noEmit: errors the type baseline does not cover:",
          "src/core/bad.ts(8,34): error TS2345: Argument of type 'string' is not assignable to parameter of type 'number'.",
          "passed   depcruise (0.0 s)",
        ].join("\n"),
      );
      expect(result.stdout).not.toContain("TS2322");
      expect(result.stdout).not.toContain("src/core/covered.ts");
      expect(result.stdout).not.toContain("Types of property 'name'");
      expect(result.stdout).not.toContain("The types of 'nested.port'");
      expect(checkLog(dir)).toContain(tsc.stdout);
    });

    it("prints all errors of a file and code that exceed the baseline, with their indented continuation lines", () => {
      const { dir } = adopted();
      const tsc = tscRun("failMulti");

      const result = runWithTsc(dir, tsc, {
        "src/core/bad.ts": { TS2322: 2, TS2345: 1 },
        "src/core/covered.ts": { TS2322: 1, TS2375: 1 },
      });

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toContain(
        [
          "FAILED   tsc --noEmit (0.0 s)",
          "tsc --noEmit: errors the type baseline does not cover:",
          "src/core/bad.ts(1,14): error TS2322: Type 'string' is not assignable to type 'number'.",
          "src/core/bad.ts(2,14): error TS2322: Type 'string' is not assignable to type 'number'.",
          "src/core/bad.ts(6,14): error TS2322: Type 'Source' is not assignable to type 'Target'.",
          "  The types of 'nested.port' are incompatible between these types.",
          "    Type 'string' is not assignable to type 'number'.",
          "passed   depcruise (0.0 s)",
        ].join("\n"),
      );
      expect(result.stdout).not.toContain("TS2345");
      expect(result.stdout).not.toContain("src/core/covered.ts");
      expect(result.stdout).not.toContain("Types of property 'name'");
      expect(checkLog(dir)).toContain(tsc.stdout);
    });

    it("prints an uncovered error without a file under the heading", () => {
      const { dir } = adopted();
      const tsc = tscRun("failNoFile");

      const result = runWithTsc(dir, tsc);

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toContain(
        [
          "FAILED   tsc --noEmit (0.0 s)",
          "tsc --noEmit: errors the type baseline does not cover:",
          "error TS5058: The specified path does not exist: 'missing.json'.",
          "passed   depcruise (0.0 s)",
        ].join("\n"),
      );
      expect(checkLog(dir)).toContain(tsc.stdout);
    });

    it("prints the last 100 lines when tsc fails without any parseable error", () => {
      const { dir } = adopted();
      const lines = Array.from({ length: 105 }, (_, i) => `crash line ${String(i + 1)}`);
      const tsc: RunResult = { exitCode: 134, stdout: "", stderr: `${lines.join("\n")}\n` };

      const result = runWithTsc(dir, tsc);

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toContain(
        [
          "FAILED   tsc --noEmit (0.0 s)",
          "(5 earlier lines left out; the check log has them all)",
          ...lines.slice(5),
          "passed   depcruise (0.0 s)",
        ].join("\n"),
      );
      expect(result.stdout).not.toContain("\ncrash line 5\n");
      expect(result.stdout).not.toContain("errors the type baseline does not cover");
      expect(checkLog(dir)).toContain(`${lines.join("\n")}\n`);
    });

    it("prints the heading and tsc's full output when the check log cannot be written", () => {
      const { dir } = adopted();
      const tsc = tscRun("failMulti");
      rmSync(join(dir, "node_modules/.cache/numenor"), { recursive: true, force: true });
      write(dir, { "node_modules/.cache/numenor": "not a directory\n" });

      const result = runWithTsc(dir, tsc, {
        "src/core/bad.ts": { TS2322: 3 },
        "src/core/covered.ts": { TS2322: 1, TS2375: 1 },
      });

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toContain(
        [
          "FAILED   tsc --noEmit (0.0 s)",
          "tsc --noEmit: errors the type baseline does not cover:",
          tsc.stdout.trimEnd(),
          "passed   depcruise (0.0 s)",
        ].join("\n"),
      );
      expect(result.stdout).not.toContain("Full output:");
      expect(result.stderr).toMatch(
        /^numenor check: could not write the check log \(.+\); failing steps are printed in full\.\n$/,
      );
    });
  });

  describe("hiding npm notice run lines in failed steps", () => {
    it("leaves npm notice run lines out of failed npm test and npx steps while keeping npm error, log and --verbose", () => {
      const { dir } = adopted();
      const calls: string[] = [];
      const base = replay(["eslint", "prettier"]);
      const npmTestNotices = "npm notice run myapp@1.0.0 test\nnpm notice run vitest run\n";
      const eslintNotices =
        "npm notice run myapp@1.0.0 npx\nnpm notice run 'eslint' . --pass-on-unpruned-suppressions\n";
      const prettierNotices =
        "npm notice run myapp@1.0.0 npx\nnpm notice run 'prettier' --check .\n";

      const runner: ProcessRunner = {
        run(command, args, cwd) {
          calls.push(`${command} ${args.join(" ")}`);
          if (command === "npm" && args[0] === "test") {
            return {
              exitCode: 1,
              stdout: " Test Files  1 failed (1)\n",
              stderr: `${npmTestNotices}npm error Lifecycle script \`test\` failed with error:\n`,
            };
          }
          if (command === "npx" && args.includes("eslint")) {
            const fail = base.run(command, args, cwd);
            return { ...fail, stderr: `${eslintNotices}${fail.stderr}` };
          }
          if (command === "npx" && args.includes("prettier")) {
            const fail = base.run(command, args, cwd);
            return { ...fail, stderr: `${prettierNotices}${fail.stderr}` };
          }
          return base.run(command, args, cwd);
        },
      };

      const result = main(["check"], {
        version: "0.0.0",
        cwd: dir,
        ports: { runner, clock: { now: () => 0 } },
      });

      expect(result.exitCode).toBe(1);
      expect(calls).toContain("npm test");
      expect(result.stdout).toContain(" Test Files  1 failed (1)\n");
      expect(result.stdout).toContain("npm error Lifecycle script `test` failed with error:\n");
      expect(result.stdout).toContain("Unexpected var, use let or const instead  no-var");
      expect(result.stdout).toContain("[warn] src/core/ugly.ts");
      expect(result.stdout).not.toContain("npm notice run ");

      const log = checkLog(dir);
      expect(log).toContain(npmTestNotices);
      expect(log).toContain(eslintNotices);
      expect(log).toContain(prettierNotices);

      const verbose = main(["check", "--verbose"], {
        version: "0.0.0",
        cwd: dir,
        ports: { runner, clock: { now: () => 0 } },
      });
      expect(verbose.exitCode).toBe(1);
      expect(verbose.stdout).toContain(npmTestNotices);
      expect(verbose.stdout).toContain(eslintNotices);
      expect(verbose.stdout).toContain(prettierNotices);
    });

    it("prints failing steps in full, including npm notice run lines, when the check log cannot be written", () => {
      const { dir } = adopted();
      rmSync(join(dir, "node_modules/.cache/numenor"), { recursive: true, force: true });
      write(dir, { "node_modules/.cache/numenor": "not a directory\n" });
      const base = replay([]);
      const npmTestNotices = "npm notice run myapp@1.0.0 test\nnpm notice run vitest run\n";
      const runner: ProcessRunner = {
        run(command, args, cwd) {
          if (command === "npm" && args[0] === "test") {
            return {
              exitCode: 1,
              stdout: " Test Files  1 failed (1)\n",
              stderr: npmTestNotices,
            };
          }
          return base.run(command, args, cwd);
        },
      };

      const result = main(["check"], {
        version: "0.0.0",
        cwd: dir,
        ports: { runner, clock: { now: () => 0 } },
      });

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toContain(npmTestNotices);
      expect(result.stdout).toContain(" Test Files  1 failed (1)\n");
      expect(result.stdout).not.toContain("Full output:");
      expect(result.stderr).toMatch(
        /^numenor check: could not write the check log \(.+\); failing steps are printed in full\.\n$/,
      );
    });

    it("never takes lint baseline failure detail from npm notice run lines when eslint crashes", () => {
      const { dir } = adopted();
      write(dir, {
        "eslint-suppressions.json":
          '{\n  "src/core/old.js": {\n    "no-var": {\n      "count": 1\n    }\n  }\n}\n',
      });
      const base = replay([]);
      const eslintNotices =
        "npm notice run myapp@1.0.0 npx\nnpm notice run 'eslint' . --prune-suppressions\n";
      const runner: ProcessRunner = {
        run(command, args, cwd) {
          if (args.includes("--prune-suppressions")) {
            return {
              exitCode: 2,
              stdout: "",
              stderr: `${eslintNotices}Invalid option '--bad'\n`,
            };
          }
          return base.run(command, args, cwd);
        },
      };

      const result = main(["check"], {
        version: "0.0.0",
        cwd: dir,
        ports: { runner, clock: { now: () => 0 } },
      });

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toContain("Invalid option '--bad'");
      expect(result.stdout).not.toContain("npm notice run ");
      expect(checkLog(dir)).toContain(eslintNotices);
    });
  });
});
