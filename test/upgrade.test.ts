import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readPythonKit } from "../src/adapters/kit.ts";
import type { PythonKit } from "../src/core/languages/python/kit.ts";
import type { ProcessRunner } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";

const here = new URL(".", import.meta.url).pathname;
const INIT = ["init", "--python", "--pattern", "hexagonal", "--package", "myapp"];
const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Step {
  command: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
}
interface Captured {
  readonly typeBaseline: string;
  readonly steps: readonly Step[];
}

const legacy = JSON.parse(
  readFileSync(join(here, "fixtures/captured/legacy.json"), "utf8"),
) as Captured;

function sh(cwd: string, ...args: string[]): string {
  const run = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
  return run.stdout;
}

/** Version 1 of the kit, as shipped, and a version 2 whose preset adds a rule. */
const KIT_V1: PythonKit = readPythonKit();
const KIT_V2: PythonKit = {
  ...KIT_V1,
  ruffToml: `${KIT_V1.ruffToml}\n[lint]\nextend-select = ["B"]\n`,
  versions: { ...KIT_V1.versions, ruff: "0.18.0" },
};

/** A project the old kit found nothing wrong in: every tool answers with an empty result. */
const quiet: ProcessRunner = {
  run: (_command, args) => ({
    exitCode: 0,
    stdout: args.includes("ruff")
      ? "[]"
      : args.includes("--outputjson")
        ? '{"generalDiagnostics":[]}'
        : "3.13.1\n",
    stderr: "",
  }),
};

/** Replays the real tool output captured on the legacy project, which the new kit finds fault with. */
const strict: ProcessRunner = {
  run(command, args, cwd) {
    const line = [command, ...args].join(" ");
    const found = legacy.steps.find((step) => step.command === line);
    if (args.includes("--writebaseline")) {
      mkdirSync(join(cwd, ".basedpyright"), { recursive: true });
      writeFileSync(join(cwd, ".basedpyright/baseline.json"), legacy.typeBaseline);
    }
    if (found === undefined) return { exitCode: 0, stdout: "", stderr: "" };
    return {
      exitCode: found.exitCode,
      stdout: found.stdout.replaceAll("<project>", cwd),
      stderr: found.stderr.replaceAll("<project>", cwd),
    };
  },
};

function run(
  dir: string,
  version: string,
  kit: PythonKit,
  runner: ProcessRunner,
  ...args: string[]
) {
  return main(args, { version, cwd: dir, ports: { runner, kit: () => kit } });
}

/** The legacy project adopted with kit 0.1.0, committed on main, with a branch `upgrade` checked out. */
function adoptedOnMain(): string {
  const dir = mkdtempSync(join(tmpdir(), "numenor-upgrade-"));
  temps.push(dir);
  cpSync(join(here, "fixtures/projects/legacy"), dir, { recursive: true });
  sh(dir, "init", "-q", "-b", "main");
  sh(dir, "config", "user.email", "t@example.com");
  sh(dir, "config", "user.name", "t");
  sh(dir, "add", "-A");
  sh(dir, "commit", "-q", "-m", "start");
  expect(run(dir, "0.1.0", KIT_V1, quiet, ...INIT).exitCode).toBe(0);
  sh(dir, "add", "-A");
  sh(dir, "commit", "-q", "-m", "adopt");
  sh(dir, "checkout", "-q", "-b", "upgrade");
  return dir;
}

/** package.json and package-lock.json as `npm install -D --save-exact` of the kit leaves them. */
function installKit(dir: string, version: string, extra: Record<string, unknown> = {}): void {
  const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as object;
  const devDependencies = { "@fredericogon/numenor": version };
  const text = JSON.stringify({ ...manifest, devDependencies, ...extra }, null, 2);
  writeFileSync(join(dir, "package.json"), `${text}\n`);
  const lock = { lockfileVersion: 3, packages: { "": { devDependencies } } };
  writeFileSync(join(dir, "package-lock.json"), `${JSON.stringify(lock, null, 2)}\n`);
}

/** `adoptedOnMain`, with kit 0.1.0 installed and committed as a dependency. */
function adoptedWithKitInstalled(): string {
  const dir = adoptedOnMain();
  installKit(dir, "0.1.0");
  sh(dir, "add", "-A");
  sh(dir, "commit", "-q", "-m", "install the kit");
  return dir;
}

describe("numenor upgrade", () => {
  it("rewrites the kit, adds the new violations to the baselines and lists them", () => {
    const dir = adoptedOnMain();
    const result = run(dir, "0.2.0", KIT_V2, strict, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).toContain(
      [
        "  pyproject.toml (numenor dependency group)",
        "  uv.lock (uv lock)",
        "",
        "Changed baseline files:",
        "  .basedpyright/baseline.json",
        "  pyproject.toml",
        "",
        "Added ",
      ].join("\n"),
    );
    expect(result.stdout).toContain("lint baseline: myapp/legacy.py");
    expect(result.stdout).toContain("format baseline: myapp/legacy.py");
    expect(result.stdout).toContain("type baseline: myapp/legacy.py reportUnusedImport");
    expect(readFileSync(join(dir, ".numenor/ruff.toml"), "utf8")).toContain("extend-select");
    expect(readFileSync(join(dir, ".numenor/README.md"), "utf8")).toContain("Númenor 0.2.0");
    const pyproject = readFileSync(join(dir, "pyproject.toml"), "utf8");
    expect(pyproject).toContain('"ruff==0.18.0"');
    expect(pyproject).not.toContain('"ruff==0.17.7"');
    expect(pyproject).toContain("myapp/legacy.py");
  });

  it("omits the changed baseline files heading when no baseline file content changed", () => {
    const dir = adoptedOnMain();
    mkdirSync(join(dir, ".basedpyright"), { recursive: true });
    writeFileSync(join(dir, ".basedpyright/baseline.json"), legacy.typeBaseline);
    sh(dir, "add", "-A");
    sh(dir, "commit", "-q", "-m", "record type baseline");
    const rewriteSameTypes: ProcessRunner = {
      run(command, args, cwd) {
        if (args.includes("--writebaseline")) {
          writeFileSync(join(cwd, ".basedpyright/baseline.json"), legacy.typeBaseline);
          return { exitCode: 0, stdout: "", stderr: "" };
        }
        return quiet.run(command, args, cwd);
      },
    };

    const result = run(dir, "0.2.0", KIT_V2, rewriteSameTypes, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).toContain("  pyproject.toml (numenor dependency group)");
    expect(result.stdout).not.toContain("Changed baseline files:");
  });

  it("lists a standalone ruff.toml when it holds the changed Ruff baseline", () => {
    const dir = adoptedOnMain();
    writeFileSync(join(dir, "ruff.toml"), 'extend = ".numenor/ruff.toml"\n');
    sh(dir, "add", "ruff.toml");
    sh(dir, "commit", "-q", "-m", "use standalone ruff.toml");

    const result = run(dir, "0.2.0", KIT_V2, strict, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).toContain(
      ["Changed baseline files:", "  .basedpyright/baseline.json", "  ruff.toml", ""].join("\n"),
    );
  });

  it("leaves check passing and the branch passing the loosening guard", () => {
    const dir = adoptedOnMain();
    run(dir, "0.2.0", KIT_V2, strict, "upgrade");
    sh(dir, "add", "-A");
    sh(dir, "commit", "-q", "-m", "upgrade");

    const check = run(dir, "0.2.0", KIT_V2, strict, "check");

    expect(check.stdout).toContain("passed   loosening guard");
    expect(check).toMatchObject({ exitCode: 0 });
  });

  it("explains a mixed upgrade with a source change and lists suppressions with undo advice", () => {
    const dir = adoptedOnMain();
    run(dir, "0.2.0", KIT_V2, strict, "upgrade");
    writeFileSync(
      join(dir, "myapp/legacy.py"),
      `${readFileSync(join(dir, "myapp/legacy.py"), "utf8")}\n# noqa: F401\n`,
    );
    sh(dir, "add", "-A");
    sh(dir, "commit", "-q", "-m", "upgrade and edit");

    const check = run(dir, "0.2.0", KIT_V2, strict, "check");

    expect(check.exitCode).toBe(1);
    expect(check.stdout).toContain("FAILED   loosening guard");
    expect(check.stdout).toContain("upgrades Númenor from 0.1.0 to 0.2.0");
    expect(check.stdout).toContain("another file: myapp/legacy.py.");
    expect(check.stdout).toContain(
      "Put the upgrade on a branch of its own, merge it first, then bring this branch up to date.",
    );
    expect(check.stdout).not.toContain(".numenor/:");
    expect(check.stdout).toContain("  format baseline: added myapp/legacy.py");
    expect(check.stdout).toContain('  suppression: added myapp/legacy.py "# noqa: F401"');
    expect(check.stdout).toContain("Undo the loosening");
  });

  it("changes only kit-owned files and baselines", () => {
    const dir = adoptedOnMain();
    run(dir, "0.2.0", KIT_V2, strict, "upgrade");

    const changed = sh(dir, "status", "--porcelain", "--untracked-files=all")
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => line.slice(3))
      .sort();

    expect(changed).toEqual([
      ".basedpyright/baseline.json",
      ".numenor/README.md",
      ".numenor/ruff.toml",
      ".numenor/versions.json",
      "pyproject.toml",
    ]);
    expect(sh(dir, "diff", "--", "myapp", "tests", "numenor.json", "CLAUDE.md", "docs")).toBe("");
  });

  it("keeps every line of the project's own pyproject.toml", () => {
    const dir = adoptedOnMain();
    const before = readFileSync(join(dir, "pyproject.toml"), "utf8");
    run(dir, "0.2.0", KIT_V2, strict, "upgrade");
    const after = readFileSync(join(dir, "pyproject.toml"), "utf8").split("\n");

    const lost = before
      .split("\n")
      .filter((line) => line.trim() !== "" && !line.includes("==") && !after.includes(line));
    expect(lost).toEqual([]);
  });

  it("refuses with uncommitted changes to tracked files", () => {
    const dir = adoptedOnMain();
    writeFileSync(join(dir, "pyproject.toml"), "# edited\n");

    const result = run(dir, "0.2.0", KIT_V2, strict, "upgrade");

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("uncommitted");
    expect(readFileSync(join(dir, ".numenor/README.md"), "utf8")).toContain("Númenor 0.1.0");
  });

  it("runs right after the new version was installed, before that is committed", () => {
    const dir = adoptedWithKitInstalled();
    installKit(dir, "0.2.0");

    const result = run(dir, "0.2.0", KIT_V2, strict, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(readFileSync(join(dir, ".numenor/README.md"), "utf8")).toContain("Númenor 0.2.0");
    expect(readFileSync(join(dir, "package.json"), "utf8")).toContain('numenor": "0.2.0"');
  });

  it.each<[string, (dir: string) => void]>([
    [
      "another change in package.json",
      (dir) => {
        installKit(dir, "0.2.0", { scripts: { check: "true" } });
      },
    ],
    [
      "a change in another tracked file",
      (dir) => {
        installKit(dir, "0.2.0");
        writeFileSync(join(dir, "myapp/legacy.py"), "x = 1\n");
      },
    ],
    [
      "a lockfile change without a new kit version",
      (dir) => {
        writeFileSync(join(dir, "package-lock.json"), "{}\n");
      },
    ],
    [
      "the kit removed from package.json",
      (dir) => {
        installKit(dir, "0.2.0", { devDependencies: {} });
      },
    ],
    [
      "a package.json that is not valid JSON",
      (dir) => {
        writeFileSync(join(dir, "package.json"), "{\n");
      },
    ],
  ])("refuses %s", (_name, change) => {
    const dir = adoptedWithKitInstalled();
    change(dir);

    const result = run(dir, "0.2.0", KIT_V2, strict, "upgrade");

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("uncommitted");
    expect(readFileSync(join(dir, ".numenor/README.md"), "utf8")).toContain("Númenor 0.1.0");
  });

  it("refuses in a project that has not adopted the kit", () => {
    const dir = mkdtempSync(join(tmpdir(), "numenor-upgrade-"));
    temps.push(dir);
    sh(dir, "init", "-q", "-b", "main");

    const result = run(dir, "0.2.0", KIT_V2, strict, "upgrade");

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("numenor.json");
  });
});
