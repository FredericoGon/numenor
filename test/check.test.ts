import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { nodeFileSystem } from "../src/adapters/filesystem.ts";
import {
  readRuffBaselines,
  ruffConfigFor,
  UNBASELINED_CONFIG,
  writeRuffBaselines,
} from "../src/core/languages/python/ruff-config.ts";
import type { Clock, FileSystem, Output, Ports, ProcessRunner } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";

const here = new URL(".", import.meta.url).pathname;
const INIT = ["init", "--python", "--pattern", "hexagonal", "--package", "myapp"];
const CHECK_COMMANDS = [
  "uv run --group numenor ruff format --check",
  "uv run --group numenor ruff check",
  "uv run --group numenor basedpyright",
  "uv run --group numenor lint-imports --config .numenor/importlinter.toml",
  "uv run --group numenor python -m pytest -o strict=true --import-mode=importlib -ra --cov --cov-branch",
];
const LINT_BASELINE_COMMAND =
  "uv run --group numenor ruff check --config .numenor-ruff-unbaselined.toml --output-format json";
const FORMAT_BASELINE_COMMAND =
  "uv run --group numenor ruff format --check --config .numenor-ruff-unbaselined.toml --output-format json";
const TYPES_BASELINE_COMMAND =
  "uv run --group numenor basedpyright --outputjson --baselinefile .basedpyright/none.json";
const TYPES_WRITE_BASELINE_COMMAND = "uv run --group numenor basedpyright --writebaseline";
const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Captured {
  readonly kitVersion: string;
  /** The file `basedpyright --writebaseline` wrote during init, when it wrote one. */
  readonly typeBaseline?: string;
  readonly initSteps: readonly Step[];
  readonly tools: Record<string, string>;
  readonly steps: readonly Step[];
  readonly shrinkSteps?: readonly Step[];
  readonly afterShrinkSteps?: readonly Step[];
}

interface Step {
  command: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

function captured(project: string): Captured {
  return JSON.parse(
    readFileSync(join(here, `fixtures/captured/${project}.json`), "utf8"),
  ) as Captured;
}

function sh(cwd: string, command: string, ...args: string[]): void {
  const run = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`${command} ${args.join(" ")}: ${run.stderr}`);
}

/**
 * Replays the captured output of the real tools; uv itself is faked as installed. Captured paths
 * are stored as `<project>` and are filled in with the real folder.
 */
function replay(steps: readonly Step[], typeBaseline?: string): ProcessRunner {
  return {
    run(command, args, cwd) {
      const line = [command, ...args].join(" ");
      const found = steps.find((candidate) => candidate.command === line);
      if (found !== undefined) {
        if (args.includes("--writebaseline") && typeBaseline !== undefined) {
          mkdirSync(join(cwd, ".basedpyright"), { recursive: true });
          writeFileSync(join(cwd, ".basedpyright/baseline.json"), typeBaseline);
        }
        return {
          exitCode: found.exitCode,
          stdout: found.stdout.replaceAll("<project>", cwd),
          stderr: found.stderr.replaceAll("<project>", cwd),
        };
      }
      if (args[0] === "python") return { exitCode: 0, stdout: "3.13.1\n", stderr: "" };
      return { exitCode: 0, stdout: "", stderr: "" };
    },
  };
}

/** An adopted copy of a fixture project, in a throwaway git repository. */
function adopted(
  project: string,
  variant?: string,
): { dir: string; runner: ProcessRunner; record: Captured } {
  const record = captured(project);
  const dir = mkdtempSync(join(tmpdir(), "numenor-check-"));
  temps.push(dir);
  cpSync(join(here, "fixtures/projects", project), dir, { recursive: true });
  sh(dir, "git", "init", "-q", "-b", "main");
  sh(dir, "git", "config", "user.email", "t@example.com");
  sh(dir, "git", "config", "user.name", "t");
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", "start");
  const init = main(INIT, {
    version: record.kitVersion,
    cwd: dir,
    ports: { runner: replay(record.initSteps, record.typeBaseline) },
  });
  expect(init.exitCode).toBe(0);
  if (variant === undefined) return { dir, runner: replay(record.steps), record };
  const changed = captured(`${project}.${variant}`);
  const overlayDir = join(here, "fixtures/overlays", project, variant);
  for (const entry of readdirSync(overlayDir)) {
    if (entry === "_removed.json") continue;
    cpSync(join(overlayDir, entry), join(dir, entry), { recursive: true });
  }
  const removedPath = join(overlayDir, "_removed.json");
  if (existsSync(removedPath)) {
    for (const rel of JSON.parse(readFileSync(removedPath, "utf8")) as string[]) {
      rmSync(join(dir, rel), { recursive: true, force: true });
    }
  }
  return { dir, runner: replay(changed.steps), record: changed };
}

function check(setup: ReturnType<typeof adopted>) {
  return main(["check"], {
    version: setup.record.kitVersion,
    cwd: setup.dir,
    ports: { runner: setup.runner },
  });
}

function checkLog(dir: string): string {
  return readFileSync(join(dir, "node_modules/.cache/numenor/check.log"), "utf8");
}

function recordRunner(inner: ProcessRunner): { runner: ProcessRunner; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    runner: {
      run(command, args, cwd) {
        calls.push([command, ...args].join(" "));
        return inner.run(command, args, cwd);
      },
    },
  };
}

function watchTempRuffConfig(): {
  fs: FileSystem;
  writes: number;
  removals: number;
} {
  const state = {
    writes: 0,
    removals: 0,
    fs: {
      ...nodeFileSystem,
      writeText(path: string, content: string) {
        if (path.endsWith(UNBASELINED_CONFIG)) state.writes++;
        nodeFileSystem.writeText(path, content);
      },
      remove(path: string) {
        if (path.endsWith(UNBASELINED_CONFIG)) state.removals++;
        nodeFileSystem.remove(path);
      },
    } satisfies FileSystem,
  };
  return state;
}

/** Extracts the log text of one step: from the end of `previousStep` to the end of `step`. */
function logSection(log: string, previousStep: string, step: string): string {
  const prevMatch = new RegExp(`(?:passed|FAILED|skipped) +${previousStep} \\([^\\n]*\\)\\n`).exec(
    log,
  );
  const stepMatch = new RegExp(`(?:passed|FAILED|skipped) +${step} \\([^\\n]*\\)\\n`).exec(log);
  expect(prevMatch).not.toBeNull();
  expect(stepMatch).not.toBeNull();
  const start = (prevMatch?.index ?? 0) + (prevMatch?.[0].length ?? 0);
  const end = stepMatch?.index ?? 0;
  expect(end).toBeGreaterThanOrEqual(start);
  return log.slice(start, end);
}

describe("numenor check", () => {
  it("runs each tool once when the baselines are empty, writes them to the log, and writes no temporary Ruff config", () => {
    const setup = adopted("clean");
    const { runner, calls } = recordRunner(setup.runner);
    const tempConfig = watchTempRuffConfig();

    const result = main(["check"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner, fs: tempConfig.fs },
    });

    expect(result.exitCode).toBe(0);
    expect(calls).toEqual(CHECK_COMMANDS);
    expect(tempConfig.writes).toBe(0);
    expect(tempConfig.removals).toBe(0);
    expect(existsSync(join(setup.dir, UNBASELINED_CONFIG))).toBe(false);

    const log = checkLog(setup.dir);
    for (const command of CHECK_COMMANDS) {
      expect(log).toContain(`$ ${command}`);
      expect(result.stdout).not.toContain(`$ ${command}`);
    }
    expect(logSection(log, "pytest", "lint baseline has no stale entries")).not.toContain("$ ");
    expect(
      logSection(log, "lint baseline has no stale entries", "format baseline has no stale entries"),
    ).not.toContain("$ ");
    expect(
      logSection(log, "format baseline has no stale entries", "type baseline has no stale entries"),
    ).not.toContain("$ ");
    expect(result.stdout).toMatch(/passed {3}lint baseline has no stale entries/);
    expect(result.stdout).toMatch(/passed {3}format baseline has no stale entries/);
    expect(result.stdout).toMatch(/passed {3}type baseline has no stale entries/);
    expect(result.stdout).toContain("All 10 steps passed, 1 skipped.");
    expect(result.stdout).toContain("Full output: node_modules/.cache/numenor/check.log");
    expect(result.stdout).not.toContain("Summary:");
  });

  it("shows a lint error, a type error and a failing test in one summary", () => {
    const setup = adopted("broken", "new-code");

    const result = check(setup);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(/FAILED {3}ruff check/);
    expect(result.stdout).toMatch(/FAILED {3}basedpyright/);
    expect(result.stdout).toMatch(/FAILED {3}pytest/);
    expect(result.stdout).toMatch(/passed {3}lint-imports/);
    expect(result.stdout).toContain("Failed steps:");
    expect(result.stdout).toContain("3 of 11 steps failed, 1 skipped.");
    expect(result.stdout).toContain("F401");
  });

  it("fails and names the file when a file in .numenor/ is edited", () => {
    const setup = adopted("clean");
    const file = join(setup.dir, ".numenor/ruff.toml");
    writeFileSync(file, `${readFileSync(file, "utf8")}\nline-length = 200\n`);

    const result = check(setup);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("  .numenor/ruff.toml");
    expect(result.stdout).not.toContain("  .numenor/basedpyright.toml");
    expect(result.stdout).toMatch(/FAILED {3}\.numenor\/ is up to date/);
    expect(checkLog(setup.dir)).toContain("$ uv run --group numenor python -m pytest");
  });

  it("fails when a file in .numenor/ is missing", () => {
    const setup = adopted("clean");
    rmSync(join(setup.dir, ".numenor/importlinter.toml"));

    const result = check(setup);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("  .numenor/importlinter.toml");
  });

  it("fails when a different kit version generated .numenor/", () => {
    const setup = adopted("clean");

    const result = main(["check"], {
      version: "9.9.9",
      cwd: setup.dir,
      ports: { runner: setup.runner },
    });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("  .numenor/README.md");
  });

  it("reports a tool that cannot be started as a failed step", () => {
    const setup = adopted("clean");
    const runner: ProcessRunner = {
      run: (command, args, cwd) =>
        args.includes("basedpyright")
          ? { exitCode: null, stdout: "", stderr: "" }
          : setup.runner.run(command, args, cwd),
    };

    const result = main(["check"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner },
    });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("basedpyright (could not be started)");
  });

  it("passes when pytest collects no tests", () => {
    const setup = adopted("clean");
    const runner: ProcessRunner = {
      run: (command, args, cwd) =>
        args.includes("pytest")
          ? { exitCode: 5, stdout: "no tests ran\n", stderr: "" }
          : setup.runner.run(command, args, cwd),
    };

    const result = main(["check"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner },
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/passed {3}pytest \(/);
    expect(result.stdout).not.toContain("pytest: passed (exit code 5)");
    expect(checkLog(setup.dir)).toContain("pytest: passed (exit code 5)");
  });

  it("refuses in a project that has not adopted the kit", () => {
    const dir = mkdtempSync(join(tmpdir(), "numenor-check-"));
    temps.push(dir);
    sh(dir, "git", "init", "-q");

    const result = main(["check"], { version: "0.0.0", cwd: dir });

    expect(result).toMatchObject({ exitCode: 1, stdout: "" });
    expect(result.stderr).toContain("has not adopted the kit");
  });

  it("records the tool versions with the captured output", () => {
    for (const project of ["clean", "broken", "legacy", "arch"]) {
      const { tools } = captured(project);
      expect(Object.keys(tools).sort()).toEqual([
        "basedpyright",
        "import-linter",
        "pytest",
        "ruff",
      ]);
      for (const version of Object.values(tools)) expect(version).toMatch(/\d+\.\d+/);
    }
  });
});

function baselinesOf(dir: string): { pyproject: string; types: string } {
  return {
    pyproject: readFileSync(join(dir, "pyproject.toml"), "utf8"),
    types: readFileSync(join(dir, ".basedpyright/baseline.json"), "utf8"),
  };
}

describe("the baselines", () => {
  it("are written by init and leave check passing on a project with violations", () => {
    const setup = adopted("legacy");

    const { pyproject, types } = baselinesOf(setup.dir);
    expect(pyproject).toContain("[tool.ruff.lint.extend-per-file-ignores]");
    expect(pyproject).toMatch(/"myapp\/legacy\.py" = \[.*"F401".*\]/);
    expect(pyproject).toContain("[tool.ruff.format]");
    expect(pyproject).toMatch(/exclude = \[\n {2}"myapp\/legacy\.py",\n\]/);
    expect(Object.keys((JSON.parse(types) as { files: object }).files)).toContain(
      "./myapp/legacy.py",
    );

    const result = check(setup);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("All 10 steps passed, 1 skipped.");
  });

  it("runs all three tools again when all three baselines have entries and logs each under its baseline step", () => {
    const setup = adopted("legacy");
    const { runner, calls } = recordRunner(setup.runner);
    const tempConfig = watchTempRuffConfig();

    const result = main(["check"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner, fs: tempConfig.fs },
    });

    expect(result.exitCode).toBe(0);
    expect(calls).toEqual([
      ...CHECK_COMMANDS,
      LINT_BASELINE_COMMAND,
      FORMAT_BASELINE_COMMAND,
      TYPES_BASELINE_COMMAND,
    ]);
    expect(tempConfig.writes).toBe(2);
    expect(tempConfig.removals).toBe(2);
    expect(existsSync(join(setup.dir, UNBASELINED_CONFIG))).toBe(false);

    const log = checkLog(setup.dir);
    const stepStdout = (command: string): string => {
      const found = setup.record.steps.find((step) => step.command === command);
      expect(found).toBeDefined();
      return (found?.stdout ?? "").replaceAll("<project>", setup.dir);
    };
    const lintSection = logSection(log, "pytest", "lint baseline has no stale entries");
    expect(lintSection).toContain(`$ ${LINT_BASELINE_COMMAND}\n`);
    expect(lintSection).toContain(stepStdout(LINT_BASELINE_COMMAND));

    const formatSection = logSection(
      log,
      "lint baseline has no stale entries",
      "format baseline has no stale entries",
    );
    expect(formatSection).toContain(`$ ${FORMAT_BASELINE_COMMAND}\n`);
    expect(formatSection).toContain(stepStdout(FORMAT_BASELINE_COMMAND));

    const typesSection = logSection(
      log,
      "format baseline has no stale entries",
      "type baseline has no stale entries",
    );
    expect(typesSection).toContain(`$ ${TYPES_BASELINE_COMMAND}\n`);
    expect(typesSection).toContain(stepStdout(TYPES_BASELINE_COMMAND));
  });

  it.each<{
    only: "lint" | "format" | "types";
    expectedCommand: string;
    tempConfigWrites: number;
  }>([
    { only: "lint", expectedCommand: LINT_BASELINE_COMMAND, tempConfigWrites: 1 },
    { only: "format", expectedCommand: FORMAT_BASELINE_COMMAND, tempConfigWrites: 1 },
    { only: "types", expectedCommand: TYPES_BASELINE_COMMAND, tempConfigWrites: 0 },
  ])(
    "runs only the $only baseline tool when only the $only baseline has entries",
    ({ only, expectedCommand, tempConfigWrites }) => {
      const setup = adopted("legacy");
      const ports = { fs: nodeFileSystem } as Ports;
      const ruffConfig = ruffConfigFor(ports, setup.dir);
      const ruff = readRuffBaselines(ports, setup.dir, ruffConfig);
      writeRuffBaselines(ports, setup.dir, ruffConfig, {
        lint: only === "lint" ? ruff.lint : new Map(),
        format: only === "format" ? ruff.format : [],
      });
      if (only === "lint") {
        writeFileSync(join(setup.dir, ".basedpyright/baseline.json"), '{"files":{}}\n');
      } else if (only === "format") {
        rmSync(join(setup.dir, ".basedpyright/baseline.json"));
      }

      const { runner, calls } = recordRunner(setup.runner);
      const tempConfig = watchTempRuffConfig();

      const result = main(["check"], {
        version: setup.record.kitVersion,
        cwd: setup.dir,
        ports: { runner, fs: tempConfig.fs },
      });

      expect(result.exitCode).toBe(0);
      expect(calls).toEqual([...CHECK_COMMANDS, expectedCommand]);
      expect(tempConfig.writes).toBe(tempConfigWrites);
      expect(tempConfig.removals).toBe(tempConfigWrites);
      expect(existsSync(join(setup.dir, UNBASELINED_CONFIG))).toBe(false);

      const log = checkLog(setup.dir);
      const sections = {
        lint: logSection(log, "pytest", "lint baseline has no stale entries"),
        format: logSection(
          log,
          "lint baseline has no stale entries",
          "format baseline has no stale entries",
        ),
        types: logSection(
          log,
          "format baseline has no stale entries",
          "type baseline has no stale entries",
        ),
      };
      const expectedStdout = (
        setup.record.steps.find((step) => step.command === expectedCommand)?.stdout ?? ""
      ).replaceAll("<project>", setup.dir);
      expect(sections[only]).toContain(`$ ${expectedCommand}\n`);
      expect(sections[only]).toContain(expectedStdout);
      for (const kind of ["lint", "format", "types"] as const) {
        if (kind !== only) expect(sections[kind]).not.toContain("$ ");
      }
    },
  );

  it("fails only the stale baseline step and skips the other two when only one baseline has entries", () => {
    const setup = adopted("legacy", "fixed");
    const ports = { fs: nodeFileSystem } as Ports;
    const ruffConfig = ruffConfigFor(ports, setup.dir);
    const ruff = readRuffBaselines(ports, setup.dir, ruffConfig);
    writeRuffBaselines(ports, setup.dir, ruffConfig, { lint: ruff.lint, format: [] });
    rmSync(join(setup.dir, ".basedpyright/baseline.json"));

    const { runner, calls } = recordRunner(setup.runner);
    const result = main(["check"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner },
    });

    expect(result.exitCode).toBe(1);
    expect(calls).toEqual([...CHECK_COMMANDS, LINT_BASELINE_COMMAND]);
    expect(result.stdout).toMatch(/FAILED {3}lint baseline has no stale entries/);
    expect(result.stdout).toContain("lint baseline: myapp/legacy.py F401");
    expect(result.stdout).toMatch(/passed {3}format baseline has no stale entries/);
    expect(result.stdout).toMatch(/passed {3}type baseline has no stale entries/);
  });

  it("keeps running all three measurement commands in baseline --shrink and upgrade even when baselines are empty", () => {
    const legacy = adopted("legacy");
    const legacyShrink = recordRunner(legacy.runner);
    const legacyShrinkResult = main(["baseline", "--shrink"], {
      version: legacy.record.kitVersion,
      cwd: legacy.dir,
      ports: { runner: legacyShrink.runner },
    });
    expect(legacyShrinkResult.exitCode).toBe(0);
    expect(legacyShrink.calls).toEqual([
      LINT_BASELINE_COMMAND,
      FORMAT_BASELINE_COMMAND,
      TYPES_BASELINE_COMMAND,
    ]);

    const arch = adopted("arch", "moved-to-adapters");
    const archShrink = recordRunner(replay(arch.record.shrinkSteps ?? []));
    const archShrinkResult = main(["baseline", "--shrink"], {
      version: arch.record.kitVersion,
      cwd: arch.dir,
      ports: { runner: archShrink.runner },
    });
    expect(archShrinkResult.exitCode).toBe(0);
    expect(archShrink.calls).toEqual([
      LINT_BASELINE_COMMAND,
      FORMAT_BASELINE_COMMAND,
      TYPES_BASELINE_COMMAND,
    ]);

    const clean = adopted("clean");
    sh(clean.dir, "git", "add", "-A");
    sh(clean.dir, "git", "commit", "-q", "-m", "adopt");
    const upgradeRun = recordRunner(replay(clean.record.initSteps));
    const upgradeResult = main(["upgrade"], {
      version: clean.record.kitVersion,
      cwd: clean.dir,
      ports: { runner: upgradeRun.runner },
    });
    expect(upgradeResult.exitCode).toBe(0);
    expect(upgradeRun.calls).toEqual([
      "uv lock",
      LINT_BASELINE_COMMAND,
      FORMAT_BASELINE_COMMAND,
      TYPES_WRITE_BASELINE_COMMAND,
    ]);
  });

  it("report their counts at the end of init", () => {
    const record = captured("legacy");
    const dir = mkdtempSync(join(tmpdir(), "numenor-check-"));
    temps.push(dir);
    cpSync(join(here, "fixtures/projects/legacy"), dir, { recursive: true });
    sh(dir, "git", "init", "-q", "-b", "main");
    sh(dir, "git", "config", "user.email", "t@example.com");
    sh(dir, "git", "config", "user.name", "t");
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "start");

    const init = main(INIT, {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner: replay(record.initSteps, record.typeBaseline) },
    });

    expect(init.stdout).toMatch(/lint: [1-9]\d* \(file, rule\) entries/);
    expect(init.stdout).toMatch(/format: 1 files in format\.exclude/);
    expect(init.stdout).toMatch(/types: [1-9]\d* entries/);
    expect(init.stdout).toMatch(/architecture: 1 legacy modules in numenor\.json/);
  });

  it("fail the check on a new violation in a new file, while the baselined ones do not", () => {
    const setup = adopted("legacy", "new-violation");

    const result = check(setup);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(/FAILED {3}ruff check/);
    expect(result.stdout).toContain("myapp/fresh.py");
    expect(result.stdout).toMatch(/FAILED {3}basedpyright/);
    expect(result.stdout).not.toContain("myapp/legacy.py:1:8");
    expect(result.stdout).toMatch(/passed {3}lint baseline has no stale entries/);
  });

  it("fail the check as stale once a baselined violation is fixed, until baseline --shrink", () => {
    const setup = adopted("legacy", "fixed");

    const stale = check(setup);

    expect(stale.exitCode).toBe(1);
    expect(stale.stdout).toMatch(/FAILED {3}lint baseline has no stale entries/);
    expect(stale.stdout).toMatch(/FAILED {3}format baseline has no stale entries/);
    expect(stale.stdout).toMatch(/FAILED {3}type baseline has no stale entries/);
    expect(stale.stdout).toContain("lint baseline: myapp/legacy.py F401");
    expect(stale.stdout).toContain("format baseline: myapp/legacy.py");
    expect(stale.stdout).toContain("type baseline: myapp/legacy.py reportReturnType");
    expect(stale.stdout).toContain("numenor baseline --shrink");

    const shrink = main(["baseline", "--shrink"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner: setup.runner },
    });

    expect(shrink.exitCode).toBe(0);
    expect(shrink.stdout).toContain("lint baseline: myapp/legacy.py F401");
    expect(shrink.stdout).toContain("format baseline: myapp/legacy.py");
    const { pyproject, types } = baselinesOf(setup.dir);
    expect(pyproject).not.toContain("extend-per-file-ignores");
    expect(pyproject).not.toContain("exclude");
    expect(JSON.parse(types)).toMatchObject({ files: {} });
    expect(check(setup).exitCode).toBe(0);
  });

  it("isolates a failing baseline tool to its own step while the other two measure and log as usual", () => {
    const setup = adopted("legacy", "fixed");
    let now = 0;
    const runner: ProcessRunner = {
      run(command, args, cwd) {
        const line = [command, ...args].join(" ");
        if (line.includes("ruff check --config")) now += 100;
        if (line.includes("ruff format --check --config")) {
          now += 200;
          return {
            exitCode: 2,
            stdout: "format baseline stdout detail\n",
            stderr: "ruff format failed: invalid config\n",
          };
        }
        if (line.includes("basedpyright --outputjson")) now += 300;
        return setup.runner.run(command, args, cwd);
      },
    };

    const result = main(["check"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner, clock: { now: () => now } },
    });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("FAILED   lint baseline has no stale entries (0.1 s)\n");
    expect(result.stdout).toContain("lint baseline: myapp/legacy.py F401 (no violation)");
    expect(result.stdout).toContain("FAILED   format baseline has no stale entries (0.2 s)\n");
    expect(result.stdout).toContain("format baseline has no stale entries: could not be measured:");
    expect(result.stdout).toContain("ruff format failed: invalid config");
    expect(result.stdout).toContain("FAILED   type baseline has no stale entries (0.3 s)\n");
    expect(result.stdout).toContain(
      "type baseline: myapp/legacy.py reportReturnType (no matching error)",
    );
    expect(result.stdout).toContain("  lint baseline has no stale entries (4 stale)");
    expect(result.stdout).toContain(
      "  format baseline has no stale entries (could not be measured)",
    );
    expect(result.stdout).toContain("  type baseline has no stale entries (7 stale)");
    expect(result.stdout).not.toContain(
      "  lint baseline has no stale entries (could not be measured)",
    );
    expect(result.stdout).not.toContain(
      "  type baseline has no stale entries (could not be measured)",
    );

    const log = checkLog(setup.dir);
    const fmtCmd =
      "$ uv run --group numenor ruff format --check --config .numenor-ruff-unbaselined.toml --output-format json";
    const lintDone = log.indexOf("FAILED   lint baseline has no stale entries (0.1 s)");
    const fmtDone = log.indexOf("FAILED   format baseline has no stale entries (0.2 s)");
    const fmtSection = log.slice(lintDone, fmtDone);
    expect(fmtSection).toContain(fmtCmd);
    expect(fmtSection).toContain("format baseline stdout detail\n");
    expect(fmtSection).toContain("ruff format failed: invalid config\n");

    // When a baseline tool cannot be started on a passing baseline, the other two still pass.
    const cleanSetup = adopted("legacy");
    const noPyright: ProcessRunner = {
      run(command, args, cwd) {
        if (args.includes("--outputjson")) return { exitCode: null, stdout: "", stderr: "" };
        return cleanSetup.runner.run(command, args, cwd);
      },
    };
    const partial = main(["check"], {
      version: cleanSetup.record.kitVersion,
      cwd: cleanSetup.dir,
      ports: { runner: noPyright, clock: { now: () => 0 } },
    });
    expect(partial.exitCode).toBe(1);
    expect(partial.stdout).toContain("passed   lint baseline has no stale entries (0.0 s)\n");
    expect(partial.stdout).toContain("passed   format baseline has no stale entries (0.0 s)\n");
    expect(partial.stdout).toContain("FAILED   type baseline has no stale entries (0.0 s)\n");
    expect(partial.stdout).toContain(
      "  type baseline has no stale entries (could not be measured)",
    );
    expect(partial.stdout).toContain("1 of 11 steps failed, 1 skipped.");
  });

  it("are left alone by baseline --shrink when nothing is stale", () => {
    const setup = adopted("legacy");
    const before = baselinesOf(setup.dir);

    const shrink = main(["baseline", "--shrink"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner: setup.runner },
    });

    expect(shrink.exitCode).toBe(0);
    expect(shrink.stdout).toContain("Nothing to remove");
    expect(baselinesOf(setup.dir)).toEqual(before);
  });

  it("leave no temporary Ruff config behind", () => {
    const setup = adopted("legacy");
    check(setup);
    expect(existsSync(join(setup.dir, ".numenor-ruff-unbaselined.toml"))).toBe(false);
  });

  it("make baseline require --shrink or --report", () => {
    const setup = adopted("clean");
    const result = main(["baseline"], { version: "0.0.0", cwd: setup.dir });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("--report or --shrink");
  });

  it("reports every remaining entry once per file, with totals that add up", () => {
    const setup = adopted("legacy");
    const before = baselinesOf(setup.dir);
    const { pyproject, types } = before;
    const lintCount = [...pyproject.matchAll(/"[A-Z]+\d+"/g)].length;
    const typeCount = (JSON.parse(types) as { files: Record<string, unknown[]> }).files;
    const typeTotal = Object.values(typeCount).reduce((sum, list) => sum + list.length, 0);

    const report = main(["baseline", "--report"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner: setup.runner },
    });

    expect(report.exitCode).toBe(0);
    expect(report.stdout).toMatch(/^myapp\/legacy\.py \(\d+\)\n/);
    expect(report.stdout).toMatch(/ {2}format: not yet formatted/);
    expect(report.stdout).toMatch(/ {2}lint: .*F401/);
    expect(report.stdout).toMatch(/ {2}types: .*reportReturnType/);
    expect(report.stdout).toMatch(/ {2}architecture: legacy module/);
    expect(report.stdout.match(/^myapp\/legacy\.py/gm)).toHaveLength(1);
    const total = (kind: string): number =>
      Number(new RegExp(`^ {2}${kind}: (\\d+)$`, "m").exec(report.stdout)?.[1]);
    expect(total("lint")).toBe(lintCount);
    expect(total("types")).toBe(typeTotal);
    expect(total("format")).toBe(1);
    expect(total("architecture")).toBe(1);
    expect(total("overall")).toBe(
      total("lint") + total("types") + total("format") + total("architecture"),
    );
    expect(baselinesOf(setup.dir)).toEqual(before);
  });

  it("sorts the files by total entries, most first", () => {
    const setup = adopted("legacy");
    const typesFile = join(setup.dir, ".basedpyright/baseline.json");
    const types = JSON.parse(readFileSync(typesFile, "utf8")) as {
      files: Record<string, { code: string; range: unknown }[]>;
    };
    const entry = {
      code: "reportUnusedImport",
      range: { startColumn: 0, endColumn: 1, lineCount: 1 },
    };
    types.files["myapp/zzz.py"] = Array.from({ length: 20 }, () => entry);
    types.files["myapp/aaa.py"] = [entry];
    writeFileSync(typesFile, JSON.stringify(types));

    const report = main(["baseline", "--report"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
    });

    const order = [...report.stdout.matchAll(/^(myapp\/\S+) \(/gm)].map((match) => match[1]);
    expect(order).toEqual(["myapp/zzz.py", "myapp/legacy.py", "myapp/aaa.py"]);
    expect(report.stdout).toContain("reportUnusedImport (20)");
  });

  it("says there is no debt on an adopted project with empty baselines", () => {
    const setup = adopted("clean");
    const settingsFile = join(setup.dir, "numenor.json");
    const settings = JSON.parse(readFileSync(settingsFile, "utf8")) as object;
    writeFileSync(settingsFile, JSON.stringify({ ...settings, legacyModules: [] }));

    const report = main(["baseline", "--report"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner: setup.runner },
    });

    expect(report.exitCode).toBe(0);
    expect(report.stdout).toContain("No remaining debt");
  });
});

describe("the architecture ratchet", () => {
  it("lists top-level scripts and packages as legacy at init, and check passes with entrypoints importing core", () => {
    const setup = adopted("arch");

    const settings = JSON.parse(readFileSync(join(setup.dir, "numenor.json"), "utf8")) as {
      legacyModules: string[];
    };
    expect(settings.legacyModules).toEqual([
      "legacy_pkg",
      "legacy_pkg.calc",
      "myapp.old_util",
      "run_task",
    ]);

    const result = check(setup);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/passed {3}lint-imports/);
    expect(result.stdout).toMatch(/passed {3}module placement/);
    expect(result.stdout).toContain("All 10 steps passed, 1 skipped.");
  });

  it("fails the check when core imports a legacy module or requests, or adapters import entrypoints", () => {
    const importsLegacy = check(adopted("arch", "core-imports-legacy"));
    expect(importsLegacy.exitCode).toBe(1);
    expect(importsLegacy.stdout).toContain(
      "  lint-imports (exit code 1: broken — Core imports no legacy module and no I/O library)",
    );
    expect(importsLegacy.stdout).toContain("myapp.core is not allowed to import legacy_pkg:");
    expect(importsLegacy.stdout).toContain("myapp.core is not allowed to import myapp.old_util:");
    expect(importsLegacy.stdout).toContain("myapp.core is not allowed to import run_task:");

    const importsRequests = check(adopted("arch", "core-imports-requests"));
    expect(importsRequests.exitCode).toBe(1);
    expect(importsRequests.stdout).toContain(
      "  lint-imports (exit code 1: broken — Core imports no legacy module and no I/O library)",
    );
    expect(importsRequests.stdout).toContain("myapp.core is not allowed to import requests:");

    const adapterToEntrypoint = check(adopted("arch", "adapters-imports-entrypoints"));
    expect(adapterToEntrypoint.exitCode).toBe(1);
    expect(adapterToEntrypoint.stdout).toContain(
      "  lint-imports (exit code 1: broken — Layers: entrypoints, then adapters, then core; Adapters do not import entrypoints)",
    );
  });

  it("fails the check when a new top-level module appears outside the layers, naming it", () => {
    const setup = adopted("arch", "new-top-level");

    const result = check(setup);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(/passed {3}lint-imports/);
    expect(result.stdout).toContain("  module placement (1 outside layers)");
    expect(result.stdout).toContain("  extra_script");
  });

  it("fails as stale when a legacy module is moved into adapters until baseline --shrink, then passes", () => {
    const setup = adopted("arch", "moved-to-adapters");

    const stale = check(setup);

    expect(stale.exitCode).toBe(1);
    expect(stale.stdout).toContain("  module placement (1 stale)");
    expect(stale.stdout).toContain(
      "architecture baseline: myapp.old_util (module no longer exists)",
    );
    expect(stale.stdout).toContain("numenor baseline --shrink");
    expect(stale.stdout).toContain(
      "  lint-imports (exit code 1: Module 'myapp.old_util' does not exist.)",
    );

    const shrink = main(["baseline", "--shrink"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner: replay(setup.record.shrinkSteps ?? []) },
    });

    expect(shrink.exitCode).toBe(0);
    expect(shrink.stdout).toContain(
      "architecture baseline: myapp.old_util (module no longer exists)",
    );
    expect(JSON.parse(readFileSync(join(setup.dir, "numenor.json"), "utf8"))).toMatchObject({
      legacyModules: ["legacy_pkg", "legacy_pkg.calc", "run_task"],
    });
    expect(readFileSync(join(setup.dir, ".numenor/importlinter.toml"), "utf8")).not.toContain(
      "myapp.old_util",
    );

    const after = main(["check"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner: replay(setup.record.afterShrinkSteps ?? []) },
    });

    expect(after.exitCode).toBe(0);
    expect(after.stdout).toContain("All 10 steps passed, 1 skipped.");
  });
});

/** An adopted project committed on `main`, with a checked-out `feature` branch. */
function featureRepo(project: string): { dir: string; runner: ProcessRunner; record: Captured } {
  const setup = adopted(project);
  sh(setup.dir, "git", "add", "-A");
  sh(setup.dir, "git", "commit", "-q", "-m", "adopt numenor");
  sh(setup.dir, "git", "checkout", "-q", "-b", "feature");
  return setup;
}

describe("the loosening guard and approve-loosening", { timeout: 30_000 }, () => {
  it("prints the skip note on the base branch and on an adoption branch", () => {
    const onBase = adopted("clean");
    sh(onBase.dir, "git", "add", "-A");
    sh(onBase.dir, "git", "commit", "-q", "-m", "adopt");

    const baseCheck = check(onBase);
    expect(baseCheck.exitCode).toBe(0);
    expect(baseCheck.stdout).toContain('skipped  loosening guard (on base branch "main")');

    const record = captured("clean");
    const adoptDir = mkdtempSync(join(tmpdir(), "numenor-adopt-branch-"));
    temps.push(adoptDir);
    cpSync(join(here, "fixtures/projects/clean"), adoptDir, { recursive: true });
    sh(adoptDir, "git", "init", "-q", "-b", "main");
    sh(adoptDir, "git", "config", "user.email", "t@example.com");
    sh(adoptDir, "git", "config", "user.name", "t");
    sh(adoptDir, "git", "add", "-A");
    sh(adoptDir, "git", "commit", "-q", "-m", "before adoption");
    sh(adoptDir, "git", "checkout", "-q", "-b", "adopt-numenor");

    const init = main(INIT, {
      version: record.kitVersion,
      cwd: adoptDir,
      ports: { runner: replay(record.initSteps, record.typeBaseline) },
    });
    expect(init.exitCode).toBe(0);
    sh(adoptDir, "git", "add", "-A");
    sh(adoptDir, "git", "commit", "-q", "-m", "adopt on branch");

    const adoptCheck = main(["check"], {
      version: record.kitVersion,
      cwd: adoptDir,
      ports: { runner: replay(record.steps) },
    });
    expect(adoptCheck.exitCode).toBe(0);
    expect(adoptCheck.stdout).toContain(
      'skipped  loosening guard (base branch "main" has not adopted Númenor yet)',
    );
  });

  it("fails with a message naming the base branch when the base branch ref cannot be found", () => {
    const setup = adopted("clean");
    const settingsPath = join(setup.dir, "numenor.json");
    const settings = JSON.parse(readFileSync(settingsPath, "utf8")) as Record<string, unknown>;
    writeFileSync(
      settingsPath,
      `${JSON.stringify({ ...settings, baseBranch: "missing-trunk" }, null, 2)}\n`,
    );

    const result = check(setup);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain('Base branch "missing-trunk" could not be found');
    expect(result.stdout).toContain('  loosening guard (base branch "missing-trunk" not found)');

    const approve = main(["approve-loosening", "--reason", "test"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
    });
    expect(approve.exitCode).toBe(1);
    expect(approve.stderr).toContain("missing-trunk");
  });

  it("fails the check when growing each kind of baseline on a feature branch, listing every loosening", () => {
    const setup = featureRepo("legacy");

    // Advance main independently after branching so merge-base is exercised.
    sh(setup.dir, "git", "checkout", "-q", "main");
    writeFileSync(join(setup.dir, "NOTES.md"), "main moved ahead\n");
    sh(setup.dir, "git", "add", "NOTES.md");
    sh(setup.dir, "git", "commit", "-q", "-m", "advance main");
    sh(setup.dir, "git", "checkout", "-q", "feature");

    // 1. Lint baseline + 2. Format baseline in pyproject.toml
    const pyprojectPath = join(setup.dir, "pyproject.toml");
    let pyproject = readFileSync(pyprojectPath, "utf8");
    pyproject = pyproject.replace(
      '"myapp/legacy.py" = [',
      '"myapp/extra_lint.py" = ["E501"]\n"myapp/legacy.py" = [',
    );
    pyproject = pyproject.replace(
      '  "myapp/legacy.py",',
      '  "myapp/legacy.py",\n  "myapp/extra_format.py",',
    );
    writeFileSync(pyprojectPath, pyproject);

    // 3. Type baseline in .basedpyright/baseline.json
    const typesPath = join(setup.dir, ".basedpyright/baseline.json");
    const types = JSON.parse(readFileSync(typesPath, "utf8")) as {
      files: Record<
        string,
        { code: string; range: { startColumn: number; endColumn: number; lineCount: number } }[]
      >;
    };
    types.files["./myapp/extra_types.py"] = [
      {
        code: "reportGeneralTypeIssues",
        range: { startColumn: 0, endColumn: 3, lineCount: 1 },
      },
    ];
    writeFileSync(typesPath, `${JSON.stringify(types, null, 4)}\n`);

    // 4. Architecture baseline in numenor.json (with matching file + importlinter config)
    writeFileSync(join(setup.dir, "extra_legacy.py"), "VALUE = 1\n");
    const settingsPath = join(setup.dir, "numenor.json");
    const settings = JSON.parse(readFileSync(settingsPath, "utf8")) as {
      legacyModules: string[];
    };
    writeFileSync(
      settingsPath,
      `${JSON.stringify(
        { ...settings, legacyModules: ["extra_legacy", ...settings.legacyModules] },
        null,
        2,
      )}\n`,
    );

    sh(setup.dir, "git", "add", "-A");
    sh(setup.dir, "git", "commit", "-q", "-m", "grow all four baselines");

    const result = check(setup);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("  loosening guard (4 unapproved)");
    expect(result.stdout).toContain("  lint baseline: added myapp/extra_lint.py E501");
    expect(result.stdout).toContain("  format baseline: added myapp/extra_format.py");
    expect(result.stdout).toContain(
      "  type baseline: added myapp/extra_types.py reportGeneralTypeIssues",
    );
    expect(result.stdout).toContain("  architecture baseline: added extra_legacy");
  });

  it("fails the check when adding a Ruff ignore or lowering a basedpyright rule on a feature branch", () => {
    const setup = featureRepo("clean");
    const pyprojectPath = join(setup.dir, "pyproject.toml");
    const original = readFileSync(pyprojectPath, "utf8");

    writeFileSync(pyprojectPath, `${original}\n[tool.ruff.lint]\nignore = ["F401"]\n`);
    const ruffResult = check(setup);
    expect(ruffResult.exitCode).toBe(1);
    expect(ruffResult.stdout).toContain('  ruff config: added ignore "F401"');
    expect(ruffResult.stdout).toContain("1 of 11 steps failed.");

    writeFileSync(
      pyprojectPath,
      original.replace(
        'extends = ".numenor/basedpyright.toml"',
        'extends = ".numenor/basedpyright.toml"\nreportReturnType = "warning"',
      ),
    );
    const pyrightResult = check(setup);
    expect(pyrightResult.exitCode).toBe(1);
    expect(pyrightResult.stdout).toContain(
      '  basedpyright config: lowered reportReturnType from "error" to "warning"',
    );
    expect(pyrightResult.stdout).toContain("1 of 11 steps failed.");
  });

  it("fails on an added suppression comment, passes after approve-loosening, and ignores a removal", () => {
    const setup = featureRepo("clean");
    const file = join(setup.dir, "myapp/greeting.py");
    const original = readFileSync(file, "utf8");
    writeFileSync(file, `${original}\nVALUE = 1  # noqa: E501\n`);

    const failed = check(setup);
    expect(failed.exitCode).toBe(1);
    expect(failed.stdout).toContain('suppression: added myapp/greeting.py "# noqa: E501"');

    const approve = main(["approve-loosening", "--reason", "long line is a URL"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
    });
    expect(approve.exitCode).toBe(0);
    sh(setup.dir, "git", "add", "-A");
    sh(setup.dir, "git", "commit", "-q", "-m", "approve");
    const approved = check(setup);
    expect(approved.exitCode).toBe(0);
    expect(approved.stdout).not.toContain("approved in");
    expect(checkLog(setup.dir)).toContain("approved in");

    writeFileSync(file, original);
    expect(check(setup).exitCode).toBe(0);
  });

  it("passes after approve-loosening, fails again on one more loosening, and refuses with no loosenings", () => {
    const setup = featureRepo("clean");

    const refused = main(["approve-loosening", "--reason", "nothing changed"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
    });
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain("no loosenings");

    const missingReason = main(["approve-loosening"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
    });
    expect(missingReason.exitCode).toBe(1);
    expect(missingReason.stderr).toContain("--reason");

    const pyprojectPath = join(setup.dir, "pyproject.toml");
    const basePyproject = readFileSync(pyprojectPath, "utf8");
    writeFileSync(
      pyprojectPath,
      `${basePyproject.replace(
        'extends = ".numenor/basedpyright.toml"',
        'extends = ".numenor/basedpyright.toml"\nreportUnknownMemberType = "none"',
      )}\n[tool.ruff.lint]\nignore = ["ANN001"]\n`,
    );

    expect(check(setup).exitCode).toBe(1);

    const approved = main(
      ["approve-loosening", "--reason", "Generated SDK client lacks annotations"],
      {
        version: setup.record.kitVersion,
        cwd: setup.dir,
      },
    );
    expect(approved.exitCode).toBe(0);
    const adrRel = "docs/adr/0002-loosen-generated-sdk-client-lacks-annotations.md";
    const adrFile = join(setup.dir, adrRel);
    expect(existsSync(adrFile)).toBe(true);
    const adrText = readFileSync(adrFile, "utf8");
    expect(adrText).toContain("Generated SDK client lacks annotations");
    expect(adrText).toContain('ruff config: added ignore "ANN001"');
    expect(adrText).toContain(
      'basedpyright config: lowered reportUnknownMemberType from "error" to "none"',
    );
    expect(adrText).toMatch(/^Númenor-loosening: [0-9a-f]{64}$/m);

    // Passes immediately and after committing on the feature branch.
    const checkAfterApprove = check(setup);
    expect(checkAfterApprove.exitCode).toBe(0);
    expect(checkAfterApprove.stdout).toContain("All 11 steps passed.");

    sh(setup.dir, "git", "add", "-A");
    sh(setup.dir, "git", "commit", "-q", "-m", "loosen with ADR");
    expect(check(setup).exitCode).toBe(0);

    // Adding one more loosening invalidates the fingerprint and fails again.
    writeFileSync(
      pyprojectPath,
      readFileSync(pyprojectPath, "utf8").replace(
        'ignore = ["ANN001"]',
        'ignore = ["ANN001", "F401"]',
      ),
    );
    const extraLoosening = check(setup);
    expect(extraLoosening.exitCode).toBe(1);
    expect(extraLoosening.stdout).toContain("  loosening guard (3 unapproved)");
    expect(extraLoosening.stdout).toContain('  ruff config: added ignore "F401"');

    // A second approval picks the next free ADR number (0002) and passes again.
    const secondApprove = main(["approve-loosening", "--reason", "Also ignore unused imports"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
    });
    expect(secondApprove.exitCode).toBe(0);
    expect(existsSync(join(setup.dir, "docs/adr/0003-loosen-also-ignore-unused-imports.md"))).toBe(
      true,
    );
    expect(check(setup).exitCode).toBe(0);
  });
});

describe("numenor check options", () => {
  it("prints each step's full output as it finishes on --verbose for a passing check, and writes the same log", () => {
    const setup = adopted("legacy");
    const fixedClock: Clock = { now: () => 0 };

    const quiet = main(["check"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner: setup.runner, clock: fixedClock },
    });
    expect(quiet.exitCode).toBe(0);
    const quietLog = checkLog(setup.dir);

    let printed = "";
    const output: Output = {
      isTerminal: false,
      write(chunk) {
        printed += chunk;
      },
      writeError() {
        /* unused */
      },
    };
    const seenBeforeTool = new Map<string, string>();
    const runner: ProcessRunner = {
      run(command, args, cwd) {
        const line = [command, ...args].join(" ");
        if (!seenBeforeTool.has(line)) seenBeforeTool.set(line, printed);
        return setup.runner.run(command, args, cwd);
      },
    };

    const verbose = main(["check", "--verbose"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner, output, clock: fixedClock },
    });

    expect(verbose).toEqual({ exitCode: 0, stdout: "", stderr: "" });
    const verboseLog = checkLog(setup.dir);
    expect(verboseLog).toBe(quietLog);
    expect(printed).toBe(`${verboseLog}Full output: node_modules/.cache/numenor/check.log\n`);

    const [formatCmd, lintCmd, typesCmd] = setup.record.steps.map((step) => step.command);
    expect(seenBeforeTool.get(formatCmd ?? "")).toBe(
      "passed   .numenor/ is up to date (0.0 s)\n\n",
    );
    expect(seenBeforeTool.get(lintCmd ?? "")).toContain(`$ ${formatCmd ?? ""}\n`);
    expect(seenBeforeTool.get(lintCmd ?? "")).toContain("passed   ruff format --check (0.0 s)\n");
    expect(seenBeforeTool.get(lintCmd ?? "")).not.toContain(`$ ${lintCmd ?? ""}`);
    expect(seenBeforeTool.get(typesCmd ?? "")).toContain(`$ ${lintCmd ?? ""}\n`);
    expect(seenBeforeTool.get(typesCmd ?? "")).toContain("passed   ruff check (0.0 s)\n");
  });

  it("prints the full output of passing and failing steps on --verbose when the check fails", () => {
    const setup = adopted("broken", "new-code");
    const longOutput = Array.from({ length: 110 }, (_, i) => `fmt line ${String(i + 1)}\n`).join(
      "",
    );
    const runner: ProcessRunner = {
      run(command, args, cwd) {
        const line = [command, ...args].join(" ");
        if (line.endsWith("ruff format --check")) {
          return { exitCode: 1, stdout: longOutput, stderr: "fmt stderr\n" };
        }
        const base = setup.runner.run(command, args, cwd);
        if (line.includes("lint-imports")) {
          return { ...base, stderr: "passing step warning\n" };
        }
        return base;
      },
    };

    const result = main(["check", "--verbose"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner, clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe("");
    const log = checkLog(setup.dir);
    expect(result.stdout).toBe(`${log}Full output: node_modules/.cache/numenor/check.log\n`);
    expect(result.stdout).toContain("$ uv run --group numenor ruff format --check\n");
    expect(result.stdout).toContain(longOutput);
    expect(result.stdout).toContain("fmt stderr\n");
    expect(result.stdout).not.toContain("left out");
    expect(result.stdout).toContain("passing step warning\n");
    expect(result.stdout).toContain("F401");
    expect(result.stdout).toContain("Failed steps:");
    expect(result.stdout).toContain("4 of 11 steps failed, 1 skipped.");
  });

  it("refuses any other argument, runs no tool and leaves the old check log untouched", () => {
    const setup = adopted("clean");
    const logPath = join(setup.dir, "node_modules/.cache/numenor/check.log");
    mkdirSync(join(setup.dir, "node_modules/.cache/numenor"), { recursive: true });
    writeFileSync(logPath, "previous check log\n");

    for (const badArgs of [
      ["--verbos"],
      ["--quiet"],
      ["extra"],
      ["--verbose", "--verbos"],
    ] as const) {
      const { runner, calls } = recordRunner(setup.runner);
      const result = main(["check", ...badArgs], {
        version: setup.record.kitVersion,
        cwd: setup.dir,
        ports: { runner },
      });

      const unknown = badArgs.find((arg) => arg !== "--verbose") ?? "";
      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain(`numenor check: unknown option ${unknown}`);
      expect(result.stderr).toContain("Usage: numenor");
      expect(result.stderr).toContain("--verbose");
      expect(calls).toEqual([]);
      expect(checkLog(setup.dir)).toBe("previous check log\n");
    }
  });
});
