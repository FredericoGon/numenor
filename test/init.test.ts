import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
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
      ".gitignore",
      ".numenor/README.md",
      ".numenor/basedpyright.toml",
      ".numenor/importlinter.toml",
      ".numenor/pages/architecture/hexagonal.md",
      ".numenor/pages/principles.md",
      ".numenor/pages/python.md",
      ".numenor/ruff.toml",
      ".numenor/versions.json",
      "CLAUDE.md",
      "docs/adr/0001-adopt-numenor.md",
      "docs/coding-standards.md",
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

  it("leaves nothing under node_modules/ untracked when .gitignore does not list it", () => {
    const dir = repo({ "script.py": "print('hi')\n" });

    const result = init(dir);

    expect(result.exitCode).toBe(0);
    expect(existsSync(join(dir, "node_modules/.cache/numenor/check.log"))).toBe(true);
    expect(readFileSync(join(dir, "node_modules/.cache/numenor/.gitignore"), "utf8")).toBe("*\n");
    expect(status(dir)).not.toContain("node_modules/");
    expect(result.stdout).not.toContain("node_modules/.cache/numenor/.gitignore");
    expect(result.stdout).not.toContain("Warning:");
  });

  it("lists new files under Created and files already in the repository under Edited", () => {
    const dir = repo({ "script.py": "print('hi')\n", "CLAUDE.md": "# Notes\n" });

    const result = init(dir, FLAGS, fakeUv());

    const [created = "", edited = ""] = result.stdout
      .split("Created:\n")[1]
      ?.split("Edited (already in the repository):\n") ?? [""];
    expect(created).toContain("  numenor.json\n");
    expect(created).not.toContain("CLAUDE.md");
    expect(edited.split("\n\n")[0]).toContain("  CLAUDE.md");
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

describe("numenor init guidance, ADR and gitignore", () => {
  const read = (dir: string, path: string) => readFileSync(join(dir, path), "utf8");

  it("keeps an existing coding-standards page and AGENTS.md, adding the block and section", () => {
    const dir = repo({
      "docs/coding-standards.md": "# Standards\n\nMy own rule.\n",
      "AGENTS.md": "# Agents\n\nBe nice.\n",
    });
    const result = init(dir);

    expect(result.exitCode).toBe(0);
    const standards = read(dir, "docs/coding-standards.md");
    expect(standards.startsWith("> Coding standards kit:")).toBe(true);
    expect(standards).toContain("../.numenor/pages/principles.md");
    expect(standards.endsWith("# Standards\n\nMy own rule.\n")).toBe(true);
    const agents = read(dir, "AGENTS.md");
    expect(agents.startsWith("# Agents\n\nBe nice.\n\n## Coding standards\n")).toBe(true);
    expect(agents).toContain("npm run check");
    expect(existsSync(join(dir, "CLAUDE.md"))).toBe(false);
  });

  it("replaces an existing Coding standards section, keeping the text around it", () => {
    const before = "# Mine\n\nIntro.\n\n";
    const old =
      "## coding standards\n\nOld rule.\n\n### Sub\n\nMore.\n\n```\n## Not a heading\n```\n\n";
    const after = "## Other\n\nKeep me.\n";
    const dir = repo({ "AGENTS.md": `${before}${old}${after}` });
    const result = init(dir);

    expect(result.exitCode).toBe(0);
    const text = read(dir, "AGENTS.md");
    expect(text.startsWith(before)).toBe(true);
    expect(text.endsWith(`\n${after}`)).toBe(true);
    expect(text).not.toContain("Old rule.");
    expect(text.match(/^## coding standards/gim)).toHaveLength(1);
    expect(text).toContain("## Coding standards\n\nThe project's standards");
    expect(result.stdout).toContain(
      'Replaced the existing "Coding standards" section in AGENTS.md',
    );
    expect(result.stdout).toContain("docs/coding-standards.md");
  });

  it("replaces a section that ends the file, and does not mention a replacement otherwise", () => {
    const dir = repo({ "CLAUDE.md": "# Mine\n\n## Coding standards\n\nOld.\n" });
    const replaced = init(dir);
    expect(read(dir, "CLAUDE.md")).toMatch(/^# Mine\n\n## Coding standards\n\nThe project's/);
    expect(read(dir, "CLAUDE.md")).not.toContain("Old.");
    expect(replaced.stdout).toContain("Replaced the existing");

    const plain = init(repo({ "CLAUDE.md": "# Mine\n\n### Coding standards\n\nLevel three.\n" }));
    expect(plain.stdout).not.toContain("Replaced the existing");
  });

  it("adds the section to an existing CLAUDE.md", () => {
    const dir = repo({ "CLAUDE.md": "# Mine\n" });
    init(dir);

    expect(read(dir, "CLAUDE.md")).toMatch(/^# Mine\n\n## Coding standards\n/);
  });

  it("creates CLAUDE.md and docs/coding-standards.md when neither exists", () => {
    const dir = repo({});
    init(dir);

    expect(read(dir, "CLAUDE.md")).toMatch(/^## Coding standards\n/);
    expect(read(dir, "docs/coding-standards.md")).toMatch(/^# Coding standards\n\n> /);
  });

  it("copies the pages into .numenor/pages", () => {
    const dir = repo({});
    init(dir);

    for (const page of ["principles.md", "python.md", "architecture/hexagonal.md"]) {
      expect(read(dir, `.numenor/pages/${page}`)).toBe(read(process.cwd(), `kit/pages/${page}`));
    }
  });

  it("writes the adoption ADR with the next free number and the summary's baseline counts", () => {
    const dir = repo({
      "docs/adr/0001-first.md": "# First\n",
      "docs/adr/0007-seventh.md": "# Seventh\n",
      "old.py": "x = 1\n",
    });
    const result = init(dir);

    const adr = read(dir, "docs/adr/0008-adopt-numenor.md");
    expect(adr).toContain("# Adopt Númenor, with the hexagonal pattern as the target layout");
    expect(adr).toContain("- Lint: 0 (file, rule) entries");
    expect(adr).toContain("- Format: 0 files");
    expect(adr).toContain("- Types: 0 basedpyright");
    expect(adr).toContain("- Architecture: 1 legacy modules");
    expect(result.stdout).toContain("docs/adr/0008-adopt-numenor.md");
    expect(result.stdout).toContain("architecture: 1 legacy modules");
    expect(result.stdout).toContain("docs/coding-standards.md that repeat the kit");
  });

  it("gitignores .coverage, creating or extending .gitignore once", () => {
    const missing = repo({});
    init(missing);
    expect(read(missing, ".gitignore")).toBe(".coverage\n");

    const existing = repo({ ".gitignore": "dist" });
    init(existing);
    expect(read(existing, ".gitignore")).toBe("dist\n.coverage\n");

    const covered = repo({ ".gitignore": ".coverage\n" });
    init(covered);
    expect(read(covered, ".gitignore")).toBe(".coverage\n");
  });

  it("leaves a project whose check passes: .numenor/ matches what the kit generates", () => {
    const dir = repo({});
    init(dir);
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "adopt");

    const uv = fakeUv();
    const result = main(["check"], { version: "0.0.0", cwd: dir, ports: { runner: uv.runner } });

    expect(result.stdout).toContain(".numenor/ is up to date");
    expect(result.stdout).not.toContain(".numenor/ is up to date: FAILED");
  });
});

describe("numenor init runs the check at the end", () => {
  const PYTEST_FAILURE = [
    "============================= test session starts ==============================",
    "==================================== ERRORS ====================================",
    "_______________________ ERROR collecting tests/test_app.py _______________________",
    "E   ModuleNotFoundError: No module named 'requests'",
    "=========================== short test summary info ============================",
    "ERROR tests/test_app.py",
    "!!!!!!!!!!!!!!!!!!!! Interrupted: 1 error during collection !!!!!!!!!!!!!!!!!!!!",
  ].join("\n");

  function failingPytest(): FakeUv {
    const base = fakeUv();
    const runner: ProcessRunner = {
      run(command, args, cwd) {
        if (args.includes("pytest")) {
          return { exitCode: 2, stdout: PYTEST_FAILURE, stderr: "" };
        }
        return base.runner.run(command, args, cwd);
      },
    };
    return { runner, calls: base.calls };
  }

  it("names the pytest step and both usual causes when tests fail, and still exits 0", () => {
    const dir = repo({ "tests/test_app.py": "import requests\n" });

    const result = init(dir, FLAGS, failingPytest());

    expect(result.exitCode).toBe(0);
    const adoptedAt = result.stdout.indexOf("Númenor adopted.");
    expect(result.stdout.indexOf("FAILED   pytest")).toBeGreaterThanOrEqual(0);
    expect(result.stdout.indexOf("FAILED   pytest")).toBeLessThan(adoptedAt);
    expect(result.stdout.slice(0, adoptedAt)).toContain("ModuleNotFoundError");
    expect(result.stdout).toContain("the check fails");
    expect(result.stdout).toMatch(/pytest \(exit code 2\)/);
    expect(result.stdout).toContain("not declared in pyproject.toml `dependencies`");
    expect(result.stdout).toContain("[tool.pytest.ini_options] pythonpath");
    expect(result.stdout.slice(adoptedAt)).not.toContain("base branch");
    expect(existsSync(join(dir, "numenor.json"))).toBe(true);
    expect(readFileSync(join(dir, "node_modules/.cache/numenor/check.log"), "utf8")).toContain(
      "ModuleNotFoundError: No module named 'requests'",
    );
  });

  it("says how to fix a missing base branch, and nothing about steps that passed", () => {
    const dir = repo({ "script.py": "" });
    sh(dir, "git", "branch", "-m", "trunk");

    const result = init(dir);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('loosening guard (base branch "main" not found)');
    expect(result.stdout).toContain("git fetch origin main");
    expect(result.stdout).toContain("git branch main");
    expect(result.stdout).toContain("`baseBranch` in numenor.json");
    expect(result.stdout).not.toContain("pyproject.toml `dependencies`");
    expect(result.stdout).not.toContain("pythonpath");
  });

  it("lists the causes of every step that failed", () => {
    const dir = repo({ "tests/test_app.py": "import requests\n" });
    sh(dir, "git", "branch", "-m", "trunk");

    const result = init(dir, FLAGS, failingPytest());

    expect(result.stdout).toContain("pythonpath");
    expect(result.stdout).toContain("git branch main");
  });

  it("asks for a first commit when the repository has none yet", () => {
    const dir = mkdtempSync(join(tmpdir(), "numenor-init-"));
    temps.push(dir);
    sh(dir, "git", "init", "-q", "-b", "main");

    const result = init(dir);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("loosening guard");
    expect(result.stdout).toContain('"main" has no commit yet');
    expect(result.stdout).not.toContain("git branch main");
  });

  it("lists no causes when it knows none for the failing step", () => {
    const dir = repo({ "script.py": "" });
    const base = fakeUv();
    const runner: ProcessRunner = {
      run: (command, args, cwd) =>
        args.includes("lint-imports")
          ? { exitCode: 1, stdout: "", stderr: "" }
          : base.runner.run(command, args, cwd),
    };

    const result = init(dir, FLAGS, { runner, calls: base.calls });

    expect(result.stdout).toMatch(/lint-imports \(exit code 1/);
    expect(result.stdout).not.toContain("causes");
    expect(result.stdout).toContain(
      "see node_modules/.cache/numenor/check.log for the full output",
    );
  });

  it("says the check passed when every step passes", () => {
    const dir = repo({ "script.py": "" });

    const result = init(dir);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("The check passed");
    expect(result.stdout).not.toContain("pythonpath");
  });

  it("prints the check step lines as steps finish before the summary and writes the check log", () => {
    const dir = repo({ ".gitignore": "node_modules/\n", "script.py": "" });
    const base = fakeUv();
    let printed = "";
    let printedBeforePytest = "";
    const runner: ProcessRunner = {
      run(command, args, cwd) {
        if (args.includes("pytest")) {
          printedBeforePytest = printed;
          return { exitCode: 0, stdout: "1 passed\n", stderr: "" };
        }
        if (args.includes("ruff") && args.includes("check") && !args.includes("--output-format")) {
          return { exitCode: 0, stdout: "ruff passing note\n", stderr: "" };
        }
        return base.runner.run(command, args, cwd);
      },
    };
    const result = main(FLAGS, {
      version: "0.0.0",
      cwd: dir,
      ports: {
        runner,
        clock: { now: () => 0 },
        output: {
          isTerminal: false,
          write(text) {
            printed += text;
          },
          writeError: () => undefined,
        },
      },
    });

    expect(result.exitCode).toBe(0);
    expect(printedBeforePytest).toContain("passed   ruff check (0.0 s)\n");
    expect(printed).toBe(
      [
        "passed   .numenor/ is up to date (0.0 s)",
        "passed   ruff format --check (0.0 s)",
        "passed   ruff check (0.0 s)",
        "passed   basedpyright (0.0 s)",
        "passed   lint-imports (0.0 s)",
        "passed   pytest (0.0 s)",
        "passed   lint baseline has no stale entries (0.0 s)",
        "passed   format baseline has no stale entries (0.0 s)",
        "passed   type baseline has no stale entries (0.0 s)",
        "passed   module placement (0.0 s)",
        'skipped  loosening guard (on base branch "main")',
        "",
        "Finished in 0.0 s.",
        "All 10 steps passed, 1 skipped.",
        "Full output: node_modules/.cache/numenor/check.log",
        "",
      ].join("\n"),
    );
    expect(printed).not.toContain("ruff passing note");
    expect(result.stdout).toMatch(/^\nNúmenor adopted\./);
    expect(result.stdout).not.toContain("Warning:");

    const log = readFileSync(join(dir, "node_modules/.cache/numenor/check.log"), "utf8");
    expect(log).toContain("$ uv run --group numenor ruff check\n");
    expect(log).toContain("ruff passing note\n");
    expect(log).toContain(
      "$ uv run --group numenor python -m pytest -o strict=true --import-mode=importlib -ra --cov --cov-branch\n",
    );
    expect(log).toContain("1 passed\n");
    expect(log).toContain("All 10 steps passed, 1 skipped.\n");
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

  it("allows the kit's own install in a tracked package.json and lockfile", () => {
    const dir = repo({ "package.json": '{ "private": true }\n', "package-lock.json": "{}\n" });
    const devDependencies = { "@fredericogon/numenor": "0.0.0" };
    writeFileSync(join(dir, "package.json"), JSON.stringify({ private: true, devDependencies }));
    writeFileSync(join(dir, "package-lock.json"), JSON.stringify({ packages: {} }));

    expect(init(dir)).toMatchObject({ exitCode: 0, stderr: "" });
  });

  it("refuses another dependency installed along with the kit", () => {
    const dir = repo({ "package.json": '{ "private": true }\n' });
    const devDependencies = { "@fredericogon/numenor": "0.0.0", prettier: "3.0.0" };
    writeFileSync(join(dir, "package.json"), JSON.stringify({ private: true, devDependencies }));

    expectRefusal(dir, init(dir), "uncommitted changes", status(dir));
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

describe("numenor in a subfolder of its repository", () => {
  function inSubfolder(): { dir: string; sub: string } {
    const dir = repo({ "README.md": "# repo\n", "pkg/script.py": "print('hi')\n" });
    return { dir, sub: join(dir, "pkg") };
  }

  it("writes everything in the subfolder and points the root guidance at its standards page", () => {
    const { dir, sub } = inSubfolder();

    const result = init(sub);

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(existsSync(join(sub, "numenor.json"))).toBe(true);
    expect(existsSync(join(sub, "docs/coding-standards.md"))).toBe(true);
    expect(existsSync(join(dir, "numenor.json"))).toBe(false);
    expect(existsSync(join(sub, "CLAUDE.md"))).toBe(false);
    const guidance = readFileSync(join(dir, "CLAUDE.md"), "utf8");
    expect(guidance).toContain("`pkg/docs/coding-standards.md`");
    expect(guidance).not.toContain("`docs/coding-standards.md`");
    expect(guidance).toContain("Run `npm run check` in `pkg/`");
  });

  it("extends the root's AGENTS.md when that is the guidance file", () => {
    const dir = repo({ "AGENTS.md": "# Agents\n", "pkg/script.py": "" });

    init(join(dir, "pkg"));

    expect(readFileSync(join(dir, "AGENTS.md"), "utf8")).toContain(
      "`pkg/docs/coding-standards.md`",
    );
  });

  it("ignores uncommitted changes outside the subfolder", () => {
    const { dir, sub } = inSubfolder();
    writeFileSync(join(dir, "README.md"), "# changed\n");

    expect(init(sub)).toMatchObject({ exitCode: 0 });
  });

  it("runs check from the subfolder, and the guard only sees changes inside it", () => {
    const { dir, sub } = inSubfolder();
    const uv = fakeUv();
    expect(init(sub, FLAGS, uv).exitCode).toBe(0);
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "adopt");
    sh(dir, "git", "checkout", "-q", "-b", "feature");
    writeFileSync(join(dir, "README.md"), "# changed outside\n");
    writeFileSync(join(dir, "other.py"), "x = 1  # noqa: E501\n");

    const run = () => main(["check"], { version: "0.0.0", cwd: sub, ports: { runner: uv.runner } });
    const outside = run();
    expect(outside.stderr).toBe("");
    expect(outside.stdout).toContain("passed   loosening guard");
    expect(outside.exitCode).toBe(0);

    const settings = JSON.parse(readFileSync(join(sub, "numenor.json"), "utf8")) as {
      legacyModules: string[];
    };
    settings.legacyModules.push("myapp.extra");
    writeFileSync(join(sub, "numenor.json"), JSON.stringify(settings, null, 2));
    const grown = run();
    expect(grown.exitCode).toBe(1);
    expect(grown.stdout).toContain("FAILED   loosening guard");
  });

  it("prints the absolute check log path on a failed check at the end of init", () => {
    const { sub } = inSubfolder();
    const base = fakeUv();
    const runner: ProcessRunner = {
      run: (command, args, cwd) =>
        args.includes("lint-imports")
          ? { exitCode: 1, stdout: "contract broken\n", stderr: "" }
          : base.runner.run(command, args, cwd),
    };

    const result = init(sub, FLAGS, { runner, calls: base.calls });
    const expectedLog = join(realpathSync(sub), "node_modules/.cache/numenor/check.log");

    expect(result.exitCode).toBe(0);
    expect(isAbsolute(expectedLog)).toBe(true);
    expect(result.stdout).toContain(`Full output: ${expectedLog}\n`);
    expect(result.stdout).toContain(`see ${expectedLog} for the full output.`);
    expect(existsSync(expectedLog)).toBe(true);
    expect(readFileSync(expectedLog, "utf8")).toContain("contract broken");
  });
});
