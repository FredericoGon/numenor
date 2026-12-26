import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readTypescriptKit } from "../src/adapters/kit.ts";
import type { TypescriptKit } from "../src/core/languages/typescript/kit.ts";
import type { ProcessRunner, RunResult } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";

const TOOLS = JSON.parse(
  readFileSync(join(import.meta.dirname, "fixtures/typescript-tools.json"), "utf8"),
) as Record<string, { pass: RunResult }>;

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

const KIT_V1 = readTypescriptKit();
/** A newer kit: a changed ESLint preset and a bumped pin. */
const KIT_V2: TypescriptKit = {
  ...KIT_V1,
  eslintConfig: `${KIT_V1.eslintConfig}\n// new rule: no-negated-condition\n`,
  versions: { ...KIT_V1.versions, eslint: "99.0.0" },
};

const NEW_TSC =
  "src/core/a.ts(1,14): error TS2322: Type 'string' is not assignable to type 'number'.\n";
const NEW_SUPPRESSIONS =
  '{\n  "src/core/a.ts": {\n    "no-negated-condition": {\n      "count": 2\n    }\n  }\n}';

/** Tools that pass, as the real ones do on a clean project. */
const quiet: ProcessRunner = {
  run(command, args, cwd) {
    const step = ["prettier", "eslint", "tsc", "depcruise"].find(
      (name) => command === "npx" && args.includes(name),
    );
    if (args.includes("--list-different")) return { exitCode: 0, stdout: "", stderr: "" };
    const found = step === undefined ? undefined : TOOLS[step]?.pass;
    if (found === undefined) return { exitCode: 0, stdout: "", stderr: "" };
    return {
      ...found,
      stdout: found.stdout.replaceAll("<project>", cwd),
      stderr: found.stderr.replaceAll("<project>", cwd),
    };
  },
};

/** What the new kit's tools find: a new lint rule, an unformatted file and a type error. */
const strict: ProcessRunner = {
  run(command, args, cwd) {
    if (args.includes("--suppress-all")) {
      write(cwd, { "eslint-suppressions.json": NEW_SUPPRESSIONS });
      return { exitCode: 0, stdout: "", stderr: "" };
    }
    if (args.includes("--list-different")) {
      return { exitCode: 1, stdout: "src/core/ugly.ts\n", stderr: "" };
    }
    if (command === "npx" && args.includes("tsc") && !args.includes("--noCheck")) {
      return { exitCode: 2, stdout: NEW_TSC, stderr: "" };
    }
    return quiet.run(command, args, cwd);
  },
};

function run(
  dir: string,
  version: string,
  kit: TypescriptKit,
  runner: ProcessRunner,
  ...args: string[]
) {
  return main(args, { version, cwd: dir, ports: { runner, kit: () => kit } });
}

/** A TypeScript project adopted with kit 0.1.0 on main, with a branch `upgrade` checked out. */
function adoptedOnMain(): string {
  const dir = mkdtempSync(join(tmpdir(), "numenor-upgrade-ts-"));
  temps.push(dir);
  sh(dir, "git", "init", "-q", "-b", "main");
  sh(dir, "git", "config", "user.email", "t@example.com");
  sh(dir, "git", "config", "user.name", "t");
  write(dir, {
    ".gitignore": "node_modules/\n",
    "package.json": `${JSON.stringify({ name: "myapp", private: true, scripts: { test: "true" }, devDependencies: { typescript: "^6.0.3" } }, null, 2)}\n`,
    "node_modules/typescript/package.json": JSON.stringify({ version: "6.0.3" }),
    "src/core/a.ts": "export const a = 1;\n",
  });
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", "start");
  const init = run(dir, "0.1.0", KIT_V1, quiet, "init", "--typescript", "--pattern", "hexagonal");
  expect(init).toMatchObject({ exitCode: 0, stderr: "" });
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", "adopt");
  sh(dir, "git", "checkout", "-q", "-b", "upgrade");
  return dir;
}

describe("numenor upgrade on a TypeScript project", { timeout: 30_000 }, () => {
  it("rewrites the kit, sets the pins, baselines what the new version finds and lists it", () => {
    const dir = adoptedOnMain();
    const result = run(dir, "0.2.0", KIT_V2, strict, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).toContain(
      [
        "  package-lock.json (npm install)",
        "",
        "Changed baseline files:",
        "  .numenor-baseline/types.json",
        "  .prettierignore",
        "  eslint-suppressions.json",
        "",
        "Added 3 violations the new version finds to the baselines:",
      ].join("\n"),
    );
    expect(result.stdout).toContain("lint baseline: src/core/a.ts no-negated-condition (2 more)");
    expect(result.stdout).toContain("format baseline: src/core/ugly.ts");
    expect(result.stdout).toContain("type baseline: src/core/a.ts TS2322");
    expect(readFileSync(join(dir, "eslint-suppressions.json"), "utf8")).toBe(
      `${NEW_SUPPRESSIONS}\n`,
    );
    expect(readFileSync(join(dir, ".numenor/eslint.config.js"), "utf8")).toContain(
      "no-negated-condition",
    );
    expect(readFileSync(join(dir, ".numenor/README.md"), "utf8")).toContain("Númenor 0.2.0");
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
      devDependencies: Record<string, string>;
    };
    expect(pkg.devDependencies.eslint).toBe("99.0.0");
    expect(pkg.devDependencies.typescript).toBe("^6.0.3");
    expect(readFileSync(join(dir, ".prettierignore"), "utf8")).toContain("src/core/ugly.ts");
    expect(JSON.parse(readFileSync(join(dir, ".numenor-baseline/types.json"), "utf8"))).toEqual({
      files: { "src/core/a.ts": { TS2322: 1 } },
    });
  });

  it("omits the changed baseline files heading when no baseline file content changed", () => {
    const dir = adoptedOnMain();
    write(dir, { "eslint-suppressions.json": `${NEW_SUPPRESSIONS}\n` });
    sh(dir, "git", "add", "eslint-suppressions.json");
    sh(dir, "git", "commit", "-q", "-m", "record normalized suppressions");
    const rewriteSame: ProcessRunner = {
      run(command, args, cwd) {
        if (args.includes("--suppress-all")) {
          // Real ESLint writes without a trailing newline; normalization restores the exact bytes.
          write(cwd, { "eslint-suppressions.json": NEW_SUPPRESSIONS });
          return { exitCode: 0, stdout: "", stderr: "" };
        }
        return quiet.run(command, args, cwd);
      },
    };

    const result = run(dir, "0.2.0", KIT_V2, rewriteSame, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).not.toContain("Changed baseline files:");
    expect(readFileSync(join(dir, "eslint-suppressions.json"), "utf8")).toBe(
      `${NEW_SUPPRESSIONS}\n`,
    );
  });

  it("lists eslint-suppressions.json when normalization adds a missing final newline", () => {
    const dir = adoptedOnMain();
    write(dir, { "eslint-suppressions.json": NEW_SUPPRESSIONS });
    sh(dir, "git", "add", "eslint-suppressions.json");
    sh(dir, "git", "commit", "-q", "-m", "record unnormalized suppressions");
    const rewriteSame: ProcessRunner = {
      run(command, args, cwd) {
        if (args.includes("--suppress-all")) {
          write(cwd, { "eslint-suppressions.json": NEW_SUPPRESSIONS });
          return { exitCode: 0, stdout: "", stderr: "" };
        }
        return quiet.run(command, args, cwd);
      },
    };

    const result = run(dir, "0.2.0", KIT_V2, rewriteSame, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(result.stdout).toContain(
      ["Changed baseline files:", "  eslint-suppressions.json", ""].join("\n"),
    );
    expect(readFileSync(join(dir, "eslint-suppressions.json"), "utf8")).toBe(
      `${NEW_SUPPRESSIONS}\n`,
    );
  });

  it("runs npm install after the pins change", () => {
    const dir = adoptedOnMain();
    const calls: string[] = [];
    const spy: ProcessRunner = {
      run(command, args, cwd) {
        calls.push(`${command} ${args.join(" ")}`);
        return strict.run(command, args, cwd);
      },
    };
    run(dir, "0.2.0", KIT_V2, spy, "upgrade");
    expect(calls[0]).toBe("npm install");
  });

  it("leaves the check passing and the branch passing the loosening guard", () => {
    const dir = adoptedOnMain();
    run(dir, "0.2.0", KIT_V2, strict, "upgrade");
    write(dir, { "package-lock.json": "{}\n" });
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "upgrade");

    const check = run(dir, "0.2.0", KIT_V2, strict, "check");

    expect(check.stdout).toContain("passed   loosening guard");
    expect(check).toMatchObject({ exitCode: 0 });
  });

  it("fails the loosening guard when the same growth comes with a source change", () => {
    const dir = adoptedOnMain();
    run(dir, "0.2.0", KIT_V2, strict, "upgrade");
    write(dir, { "src/core/a.ts": "// @ts-ignore\nexport const a = 1;\n" });
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "upgrade and edit");

    const check = run(dir, "0.2.0", KIT_V2, strict, "check");

    expect(check.exitCode).toBe(1);
    expect(check.stdout).toContain("FAILED   loosening guard");
  });

  it("changes only kit-owned files and baselines", () => {
    const dir = adoptedOnMain();
    run(dir, "0.2.0", KIT_V2, strict, "upgrade");

    const changed = sh(dir, "git", "status", "--porcelain", "--untracked-files=all")
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => line.slice(3))
      .sort();

    expect(changed).toEqual([
      ".numenor-baseline/types.json",
      ".numenor/README.md",
      ".numenor/eslint.config.js",
      ".numenor/versions.json",
      ".prettierignore",
      "eslint-suppressions.json",
      "package.json",
    ]);
  });

  it("runs right after the new version was installed, before that is committed", () => {
    const dir = adoptedOnMain();
    const install = (version: string) => {
      const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
        devDependencies: Record<string, string>;
      };
      pkg.devDependencies["@fredericogon/numenor"] = version;
      write(dir, {
        "package.json": `${JSON.stringify(pkg, null, 2)}\n`,
        "package-lock.json": `${JSON.stringify({ packages: { "": { version } } })}\n`,
      });
    };
    install("0.1.0");
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "install the kit");
    install("0.2.0");

    const result = run(dir, "0.2.0", KIT_V2, strict, "upgrade");

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(readFileSync(join(dir, ".numenor/README.md"), "utf8")).toContain("Númenor 0.2.0");
  });

  it("refuses with uncommitted changes to tracked files", () => {
    const dir = adoptedOnMain();
    write(dir, { "package.json": "{}\n" });

    const result = run(dir, "0.2.0", KIT_V2, strict, "upgrade");

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("uncommitted");
    expect(readFileSync(join(dir, ".numenor/README.md"), "utf8")).toContain("Númenor 0.1.0");
  });
});
