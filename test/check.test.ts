import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ProcessRunner } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";

const here = new URL(".", import.meta.url).pathname;
const INIT = ["init", "--python", "--pattern", "hexagonal", "--package", "myapp"];
const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Captured {
  readonly kitVersion: string;
  readonly tools: Record<string, string>;
  readonly steps: readonly {
    command: string;
    exitCode: number | null;
    stdout: string;
    stderr: string;
  }[];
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

/** Replays the captured output of the real tools; uv itself is faked as installed. */
function replay(record: Captured): ProcessRunner {
  return {
    run(command, args) {
      const line = [command, ...args].join(" ");
      const step = record.steps.find((candidate) => candidate.command === line);
      if (step !== undefined) return step;
      if (args[0] === "python") return { exitCode: 0, stdout: "3.13.1\n", stderr: "" };
      return { exitCode: 0, stdout: "", stderr: "" };
    },
  };
}

/** An adopted copy of a fixture project, in a throwaway git repository. */
function adopted(project: string): { dir: string; runner: ProcessRunner; record: Captured } {
  const record = captured(project);
  const dir = mkdtempSync(join(tmpdir(), "numenor-check-"));
  temps.push(dir);
  cpSync(join(here, "fixtures/projects", project), dir, { recursive: true });
  sh(dir, "git", "init", "-q", "-b", "main");
  sh(dir, "git", "config", "user.email", "t@example.com");
  sh(dir, "git", "config", "user.name", "t");
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", "start");
  const runner = replay(record);
  const init = main(INIT, { version: record.kitVersion, cwd: dir, ports: { runner } });
  expect(init.exitCode).toBe(0);
  return { dir, runner, record };
}

function check(setup: ReturnType<typeof adopted>) {
  return main(["check"], {
    version: setup.record.kitVersion,
    cwd: setup.dir,
    ports: { runner: setup.runner },
  });
}

describe("numenor check", () => {
  it("passes on a clean adopted project and prints the five commands", () => {
    const setup = adopted("clean");

    const result = check(setup);

    expect(result.exitCode).toBe(0);
    for (const step of setup.record.steps) expect(result.stdout).toContain(`$ ${step.command}`);
    expect(setup.record.steps.map((step) => step.command)).toEqual([
      "uv run --group numenor ruff format --check",
      "uv run --group numenor ruff check",
      "uv run --group numenor basedpyright",
      "uv run --group numenor lint-imports --config .numenor/importlinter.toml",
      "uv run --group numenor python -m pytest -o strict=true --import-mode=importlib -ra --cov --cov-branch",
    ]);
    expect(result.stdout).toContain("All 6 steps passed.");
  });

  it("shows a lint error, a type error and a failing test in one summary", () => {
    const setup = adopted("broken");

    const result = check(setup);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(/FAILED {2}ruff check/);
    expect(result.stdout).toMatch(/FAILED {2}basedpyright/);
    expect(result.stdout).toMatch(/FAILED {2}pytest/);
    expect(result.stdout).toMatch(/passed {2}lint-imports/);
    expect(result.stdout).toContain("3 of 6 steps failed.");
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
    expect(result.stdout).toMatch(/FAILED {2}\.numenor\/ is up to date/);
    expect(result.stdout).toContain("$ uv run --group numenor python -m pytest");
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
    expect(result.stdout).toContain("pytest: passed (exit code 5)");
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
    for (const project of ["clean", "broken"]) {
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
