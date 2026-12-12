import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ProcessRunner, RunResult } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";

const FLAGS = ["init", "--python", "--pattern", "hexagonal", "--package", "myapp"];
const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function sh(cwd: string, command: string, ...args: string[]): string {
  const run = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`${command} ${args.join(" ")}: ${run.stderr}`);
  return run.stdout;
}

/** A throwaway git repository holding the given files, committed. */
function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "numenor-init-"));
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

interface FakeUv {
  readonly runner: ProcessRunner;
  readonly calls: string[];
}

function fakeUv(options: { installed?: boolean; python?: string } = {}): FakeUv {
  const calls: string[] = [];
  const reply = (exitCode: number | null, stdout = ""): RunResult => ({
    exitCode,
    stdout,
    stderr: "",
  });
  const runner: ProcessRunner = {
    run(command, args) {
      calls.push([command, ...args].join(" "));
      if (options.installed === false) return reply(null);
      if (args[0] === "python") return reply(0, `${options.python ?? "3.13.1"}\n`);
      if (args.includes("ruff")) return reply(0, "[]");
      if (args.includes("--outputjson")) return reply(0, '{"generalDiagnostics":[]}');
      return reply(0, "uv 0.0.0\n");
    },
  };
  return { runner, calls };
}

function init(dir: string, args: readonly string[] = FLAGS, uv: FakeUv = fakeUv()) {
  return main(args, { version: "0.0.0", cwd: dir, ports: { runner: uv.runner } });
}

function status(dir: string): string {
  return sh(dir, "git", "status", "--porcelain", "--untracked-files=all");
}

function untracked(dir: string): string[] {
  return status(dir)
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.slice(3))
    .sort();
}

describe("numenor init on a clean Python project", () => {
  it("writes every file this ticket covers and nothing else", () => {
    const dir = repo({ "script.py": "print('hi')\n" });
    const uv = fakeUv();

    const result = init(dir, FLAGS, uv);

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(untracked(dir)).toEqual([
      ".numenor/README.md",
      ".numenor/basedpyright.toml",
      ".numenor/importlinter.toml",
      ".numenor/ruff.toml",
      ".numenor/versions.json",
      "myapp/__init__.py",
      "myapp/adapters/__init__.py",
      "myapp/core/__init__.py",
      "myapp/entrypoints/__init__.py",
      "numenor.json",
      "package.json",
      "pyproject.toml",
    ]);
    expect(uv.calls).toContain("uv lock");
  });

  it("creates a minimal pyproject with the dependency group and the extends lines", () => {
    const dir = repo({ "script.py": "" });
    init(dir);

    const pyproject = readFileSync(join(dir, "pyproject.toml"), "utf8");
    expect(pyproject).toContain('requires-python = ">=3.12"');
    expect(pyproject).toContain("[dependency-groups]");
    expect(pyproject).toContain('"ruff==');
    expect(pyproject).toContain('[tool.ruff]\nextend = ".numenor/ruff.toml"');
    expect(pyproject).toContain('[tool.basedpyright]\nextends = ".numenor/basedpyright.toml"');
  });

  it("pins the versions from versions.json", () => {
    const dir = repo({});
    init(dir);

    const versions = JSON.parse(
      readFileSync(join(dir, ".numenor/versions.json"), "utf8"),
    ) as Record<string, string>;
    expect(Object.keys(versions).sort()).toEqual([
      "basedpyright",
      "import-linter",
      "pytest",
      "pytest-cov",
      "ruff",
    ]);
    for (const version of Object.values(versions)) expect(version).toMatch(/^\d+(\.\d+)+$/);
  });

  it("writes numenor.json with the defaults and the given base branch", () => {
    const dir = repo({});
    init(dir, [...FLAGS, "--base-branch", "develop"]);

    expect(JSON.parse(readFileSync(join(dir, "numenor.json"), "utf8"))).toEqual({
      version: 1,
      language: "python",
      pattern: "hexagonal",
      package: "myapp",
      packageRoot: ".",
      baseBranch: "develop",
      legacyModules: [],
    });
  });

  it("generates an import-linter config for the layers", () => {
    const dir = repo({});
    init(dir);

    const config = readFileSync(join(dir, ".numenor/importlinter.toml"), "utf8");
    expect(config).toContain("[tool.importlinter]");
    expect(config).toContain("[[tool.importlinter.contracts]]");
    expect(config).toContain('root_package = "myapp"');
    expect(config).toContain('layers = ["myapp.entrypoints", "myapp.adapters", "myapp.core"]');
    expect(config).toContain('"subprocess"');
  });

  it("creates the layers under src/ when the project already uses it", () => {
    const dir = repo({ "src/tool/__init__.py": "" });
    init(dir);

    expect(existsSync(join(dir, "src/myapp/core/__init__.py"))).toBe(true);
    expect(existsSync(join(dir, "src/myapp/__init__.py"))).toBe(true);
    expect(existsSync(join(dir, "myapp"))).toBe(false);
    expect(JSON.parse(readFileSync(join(dir, "numenor.json"), "utf8"))).toMatchObject({
      packageRoot: "src",
      legacyModules: ["tool"],
    });
  });

  it("lists existing modules and packages outside the layers in legacyModules and importlinter.toml", () => {
    const dir = repo({
      "run_job.py": "x = 1\n",
      "helpers/__init__.py": "",
      "helpers/calc.py": "y = 2\n",
      "myapp/__init__.py": "",
      "myapp/__main__.py": "",
      "myapp/old_util.py": "z = 3\n",
      "myapp/core/already_layered.py": "ok = True\n",
      "tests/test_app.py": "",
      ".venv/lib/site.py": "",
    });
    const result = init(dir);

    expect(result.exitCode).toBe(0);
    const settings = JSON.parse(readFileSync(join(dir, "numenor.json"), "utf8")) as {
      legacyModules: string[];
    };
    expect(settings.legacyModules).toEqual([
      "helpers",
      "helpers.calc",
      "myapp.old_util",
      "run_job",
    ]);
    const config = readFileSync(join(dir, ".numenor/importlinter.toml"), "utf8");
    expect(config).toContain(
      'forbidden_modules = ["helpers", "myapp.old_util", "run_job", "subprocess", "socket", "http", "urllib", "requests", "httpx", "aiohttp"]',
    );
    expect(config).toContain('source_modules = ["myapp.adapters"]');
    expect(config).toContain('forbidden_modules = ["myapp.entrypoints"]');
    expect(result.stdout).toContain("architecture: 4 legacy modules in numenor.json");
  });

  it("sets requires-python only when it is missing, and keeps the project's settings", () => {
    const dir = repo({
      "pyproject.toml": '[project]\nname = "x"\nversion = "1"\n\n[tool.other]\nkeep = true\n',
    });
    init(dir);

    const pyproject = readFileSync(join(dir, "pyproject.toml"), "utf8");
    expect(pyproject).toContain('[project]\nrequires-python = ">=3.12"\nname = "x"');
    expect(pyproject).toContain("[tool.other]\nkeep = true");
  });

  it("leaves an existing requires-python alone", () => {
    const dir = repo({
      "pyproject.toml": '[project]\nname = "x"\nversion = "1"\nrequires-python = ">=3.13"\n',
    });
    init(dir);

    const pyproject = readFileSync(join(dir, "pyproject.toml"), "utf8");
    expect(pyproject).toContain('requires-python = ">=3.13"');
    expect(pyproject).not.toContain('">=3.12"');
  });

  it("extends an existing ruff.toml and keeps its other settings", () => {
    const dir = repo({ "ruff.toml": '# mine\nline-length = 120\n\n[lint]\nselect = ["E"]\n' });
    init(dir);

    expect(readFileSync(join(dir, "ruff.toml"), "utf8")).toBe(
      'extend = ".numenor/ruff.toml"\n# mine\nline-length = 120\n\n[lint]\nselect = ["E"]\n',
    );
    expect(readFileSync(join(dir, "pyproject.toml"), "utf8")).not.toContain("[tool.ruff]");
  });

  it("extends an existing [tool.ruff] table in pyproject.toml", () => {
    const dir = repo({
      "pyproject.toml": '[tool.ruff]\nline-length = 90\n\n[tool.ruff.lint]\nselect = ["E"]\n',
    });
    init(dir);

    const pyproject = readFileSync(join(dir, "pyproject.toml"), "utf8");
    expect(pyproject).toContain('[tool.ruff]\nextend = ".numenor/ruff.toml"\nline-length = 90');
    expect(pyproject.match(/\[tool\.ruff\]/g)).toHaveLength(1);
  });

  it("extends an existing pyrightconfig.json", () => {
    const dir = repo({ "pyrightconfig.json": '{\n    "include": ["a"]\n}\n' });
    init(dir);

    expect(JSON.parse(readFileSync(join(dir, "pyrightconfig.json"), "utf8"))).toEqual({
      include: ["a"],
      extends: ".numenor/basedpyright.toml",
    });
    expect(readFileSync(join(dir, "pyproject.toml"), "utf8")).not.toContain("basedpyright]");
  });

  it("adds the check script to an existing package.json and keeps the rest", () => {
    const dir = repo({
      "package.json": '{\n    "name": "x",\n    "scripts": {\n        "test": "t"\n    }\n}\n',
    });
    init(dir);

    expect(readFileSync(join(dir, "package.json"), "utf8")).toBe(
      '{\n    "name": "x",\n    "scripts": {\n        "test": "t",\n        "check": "numenor check"\n    }\n}\n',
    );
  });

  it("reports tool configs it found and left alone", () => {
    const dir = repo({
      "pyproject.toml": "[tool.mypy]\nstrict = true\n",
      ".flake8": "[flake8]\n",
    });
    const result = init(dir);

    expect(result.stdout).toContain("[tool.mypy] in pyproject.toml");
    expect(result.stdout).toContain(".flake8");
    expect(readFileSync(join(dir, "pyproject.toml"), "utf8")).toContain(
      "[tool.mypy]\nstrict = true",
    );
  });

  it("refuses the second run, because the tree is no longer clean", () => {
    const dir = repo({ "package.json": '{"name": "x"}\n' });
    expect(init(dir).exitCode).toBe(0);

    const second = init(dir);

    expect(second.exitCode).toBe(1);
    expect(second.stderr).toContain("uncommitted changes");
  });

  it("refuses a second adoption after the first was committed", () => {
    const dir = repo({});
    init(dir);
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "adopt");

    const second = init(dir);

    expect(second.exitCode).toBe(1);
    expect(second.stderr).toContain("already adopted");
  });
});

describe("numenor init refusals", () => {
  function expectRefusal(
    dir: string,
    result: { exitCode: number; stderr: string },
    reason: string,
    before: string,
  ) {
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(reason);
    expect(status(dir)).toBe(before);
  }

  it("refuses outside a git repository", () => {
    const dir = mkdtempSync(join(tmpdir(), "numenor-nogit-"));
    temps.push(dir);
    const result = init(dir);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("not inside a git repository");
    expect(existsSync(join(dir, "numenor.json"))).toBe(false);
  });

  it("refuses uncommitted changes to tracked files", () => {
    const dir = repo({ "script.py": "a = 1\n" });
    writeFileSync(join(dir, "script.py"), "a = 2\n");
    const before = status(dir);

    expectRefusal(dir, init(dir), "uncommitted changes", before);
  });

  it("allows untracked files", () => {
    const dir = repo({});
    writeFileSync(join(dir, "notes.txt"), "x");

    expect(init(dir).exitCode).toBe(0);
  });

  it("refuses without uv", () => {
    const dir = repo({});
    expectRefusal(dir, init(dir, FLAGS, fakeUv({ installed: false })), "uv is not installed", "");
  });

  it("refuses a project Python older than 3.12", () => {
    const dir = repo({});
    const result = init(dir, FLAGS, fakeUv({ python: "3.11.9" }));

    expectRefusal(dir, result, "3.11.9", "");
    expect(result.stderr).toContain("3.12 or newer");
  });

  it("refuses a missing flag and lists the required flags", () => {
    const dir = repo({});
    const result = init(dir, ["init", "--python", "--package", "myapp"]);

    expectRefusal(dir, result, "missing --pattern", "");
    expect(result.stderr).toContain("--python --pattern hexagonal --package <name>");
  });

  it("refuses an unsupported pattern and an invalid package name", () => {
    const dir = repo({});
    expect(
      init(dir, ["init", "--python", "--pattern", "light", "--package", "a"]).stderr,
    ).toContain("unsupported pattern");
    expect(
      init(dir, ["init", "--python", "--pattern", "hexagonal", "--package", "my-app"]).stderr,
    ).toContain("not a valid Python package name");
    expect(status(dir)).toBe("");
  });

  it("refuses a ruff config that already extends something else, writing nothing", () => {
    const dir = repo({ "ruff.toml": 'extend = "../shared.toml"\n' });
    expectRefusal(dir, init(dir), "already extends", "");
  });
});
