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
  /** The file `basedpyright --writebaseline` wrote during init, when it wrote one. */
  readonly typeBaseline?: string;
  readonly initSteps: readonly Step[];
  readonly tools: Record<string, string>;
  readonly steps: readonly Step[];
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

describe("numenor check", () => {
  it("passes on a clean adopted project and prints the five commands", () => {
    const setup = adopted("clean");

    const result = check(setup);

    expect(result.exitCode).toBe(0);
    for (const step of setup.record.steps.slice(0, 5)) {
      expect(result.stdout).toContain(`$ ${step.command}`);
    }
    expect(setup.record.steps.slice(0, 5).map((step) => step.command)).toEqual([
      "uv run --group numenor ruff format --check",
      "uv run --group numenor ruff check",
      "uv run --group numenor basedpyright",
      "uv run --group numenor lint-imports --config .numenor/importlinter.toml",
      "uv run --group numenor python -m pytest -o strict=true --import-mode=importlib -ra --cov --cov-branch",
    ]);
    expect(result.stdout).toContain("All 10 steps passed.");
  });

  it("shows a lint error, a type error and a failing test in one summary", () => {
    const setup = adopted("broken", "new-code");

    const result = check(setup);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(/FAILED {2}ruff check/);
    expect(result.stdout).toMatch(/FAILED {2}basedpyright/);
    expect(result.stdout).toMatch(/FAILED {2}pytest/);
    expect(result.stdout).toMatch(/passed {2}lint-imports/);
    expect(result.stdout).toContain("3 of 10 steps failed.");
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
    expect(result.stdout).toContain("All 10 steps passed.");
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
    expect(result.stdout).toMatch(/FAILED {2}ruff check/);
    expect(result.stdout).toContain("myapp/fresh.py");
    expect(result.stdout).toMatch(/FAILED {2}basedpyright/);
    expect(result.stdout).not.toContain("myapp/legacy.py:1:8");
    expect(result.stdout).toMatch(/passed {2}lint baseline has no stale entries/);
  });

  it("fail the check as stale once a baselined violation is fixed, until baseline --shrink", () => {
    const setup = adopted("legacy", "fixed");

    const stale = check(setup);

    expect(stale.exitCode).toBe(1);
    expect(stale.stdout).toMatch(/FAILED {2}lint baseline has no stale entries/);
    expect(stale.stdout).toMatch(/FAILED {2}format baseline has no stale entries/);
    expect(stale.stdout).toMatch(/FAILED {2}type baseline has no stale entries/);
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
    expect(result.stdout).toMatch(/passed {2}lint-imports/);
    expect(result.stdout).toMatch(/passed {2}module placement/);
    expect(result.stdout).toContain("All 10 steps passed.");
  });

  it("fails the check when core imports a legacy module or requests, or adapters import entrypoints", () => {
    const importsLegacy = check(adopted("arch", "core-imports-legacy"));
    expect(importsLegacy.exitCode).toBe(1);
    expect(importsLegacy.stdout).toContain(
      "FAILED  lint-imports (exit code 1: broken — Core imports no legacy module and no I/O library)",
    );
    expect(importsLegacy.stdout).toContain("myapp.core is not allowed to import legacy_pkg:");
    expect(importsLegacy.stdout).toContain("myapp.core is not allowed to import myapp.old_util:");
    expect(importsLegacy.stdout).toContain("myapp.core is not allowed to import run_task:");

    const importsRequests = check(adopted("arch", "core-imports-requests"));
    expect(importsRequests.exitCode).toBe(1);
    expect(importsRequests.stdout).toContain(
      "FAILED  lint-imports (exit code 1: broken — Core imports no legacy module and no I/O library)",
    );
    expect(importsRequests.stdout).toContain("myapp.core is not allowed to import requests:");

    const adapterToEntrypoint = check(adopted("arch", "adapters-imports-entrypoints"));
    expect(adapterToEntrypoint.exitCode).toBe(1);
    expect(adapterToEntrypoint.stdout).toContain(
      "FAILED  lint-imports (exit code 1: broken — Layers: entrypoints, then adapters, then core; Adapters do not import entrypoints)",
    );
  });

  it("fails the check when a new top-level module appears outside the layers, naming it", () => {
    const setup = adopted("arch", "new-top-level");

    const result = check(setup);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(/passed {2}lint-imports/);
    expect(result.stdout).toMatch(/FAILED {2}module placement \(1 outside layers\)/);
    expect(result.stdout).toContain("  extra_script");
  });

  it("fails as stale when a legacy module is moved into adapters until baseline --shrink, then passes", () => {
    const setup = adopted("arch", "moved-to-adapters");

    const stale = check(setup);

    expect(stale.exitCode).toBe(1);
    expect(stale.stdout).toMatch(/FAILED {2}module placement \(1 stale\)/);
    expect(stale.stdout).toContain(
      "architecture baseline: myapp.old_util (module no longer exists)",
    );
    expect(stale.stdout).toContain("numenor baseline --shrink");
    expect(stale.stdout).toContain(
      "FAILED  lint-imports (exit code 1: Module 'myapp.old_util' does not exist.)",
    );

    const shrink = main(["baseline", "--shrink"], {
      version: setup.record.kitVersion,
      cwd: setup.dir,
      ports: { runner: setup.runner },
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
    expect(after.stdout).toContain("All 10 steps passed.");
  });
});
