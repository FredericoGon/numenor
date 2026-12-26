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
import type { ProcessRunner } from "../src/core/ports.ts";
import {
  extendDependencyCruiserConfig,
  extendEslintConfig,
  extendPrettierConfig,
  spellOutInclude,
  unextendTsconfig,
} from "../src/core/languages/typescript/configs.ts";
import { main } from "../src/entrypoints/main.ts";

const FLAGS = ["init", "--typescript", "--pattern", "hexagonal"];
const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function sh(cwd: string, command: string, ...args: string[]): string {
  const run = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`${command} ${args.join(" ")}: ${run.stderr}`);
  return run.stdout;
}

function manifest(typescript = "^6.0.3", extra: Record<string, unknown> = {}): string {
  return `${JSON.stringify(
    { name: "myapp", private: true, devDependencies: { typescript }, ...extra },
    null,
    2,
  )}\n`;
}

function write(dir: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
}

/** A throwaway git repository holding the given files, committed. */
function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "numenor-init-ts-"));
  temps.push(dir);
  sh(dir, "git", "init", "-q", "-b", "main");
  sh(dir, "git", "config", "user.email", "t@example.com");
  sh(dir, "git", "config", "user.name", "t");
  write(dir, files);
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "--allow-empty", "-m", "start");
  return dir;
}

/** A project as `npm install` leaves it: TypeScript 6.0 installed and ignored by git. */
function project(files: Record<string, string> = {}, typescript = "6.0.3"): string {
  return repo({
    ".gitignore": "node_modules/\n",
    "package.json": manifest(),
    "node_modules/typescript/package.json": JSON.stringify({ version: typescript }),
    "src/index.ts": "export const answer = 42;\n",
    ...files,
  });
}

function fakeNpm(exitCode = 0): { runner: ProcessRunner; calls: string[] } {
  const calls: string[] = [];
  const runner: ProcessRunner = {
    run(command, args, cwd) {
      calls.push(`${command} ${args.join(" ")} (in ${cwd})`);
      return { exitCode, stdout: "", stderr: exitCode === 0 ? "" : "npm ERR! offline\n" };
    },
  };
  return { runner, calls };
}

function init(cwd: string, args: readonly string[] = FLAGS, npm = fakeNpm()) {
  return main(args, { version: "0.0.0", cwd, ports: { runner: npm.runner } });
}

function status(dir: string): string {
  return sh(dir, "git", "status", "--porcelain", "--untracked-files=all");
}

function changed(dir: string): string[] {
  return status(dir)
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.slice(3))
    .sort();
}

function read(dir: string, path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

function expectRefusal(dir: string, args: readonly string[], reason: string | RegExp) {
  const before = status(dir);
  const result = init(dir, args);
  expect(result.exitCode).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toMatch(reason);
  expect(status(dir)).toBe(before);
}

describe("numenor init --typescript on a clean project", () => {
  it("writes the expected files and nothing else", () => {
    const dir = project();
    const npm = fakeNpm();

    const result = init(dir, FLAGS, npm);

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(changed(dir)).toEqual([
      ".dependency-cruiser.cjs",
      ".numenor/README.md",
      ".numenor/dependency-cruiser.cjs",
      ".numenor/eslint.config.js",
      ".numenor/pages/architecture/hexagonal.md",
      ".numenor/pages/principles.md",
      ".numenor/pages/typescript.md",
      ".numenor/prettier.config.js",
      ".numenor/tsconfig.json",
      ".numenor/versions.json",
      ".prettierignore",
      "CLAUDE.md",
      "docs/adr/0001-adopt-numenor.md",
      "docs/coding-standards.md",
      "eslint.config.js",
      "numenor.json",
      "package.json",
      "prettier.config.js",
      "src/adapters/.gitkeep",
      "src/core/.gitkeep",
      "src/entrypoints/.gitkeep",
      "tsconfig.json",
    ]);
    expect(npm.calls[0]).toBe(`npm install (in ${sh(dir, "pwd").trim()})`);
    expect(npm.calls.slice(1).join("\n")).toContain("tsc --noEmit");
  });

  it("lists new files under Created and files already in the repository under Edited", () => {
    const dir = project({ "CLAUDE.md": "# Notes\n" });

    const result = init(dir, FLAGS, fakeNpm());

    const [created = "", edited = ""] = result.stdout
      .split("Created:\n")[1]
      ?.split("Edited (already in the repository):\n") ?? [""];
    expect(created).toContain("  numenor.json\n");
    expect(created).not.toContain("CLAUDE.md");
    expect(edited.split("\n\n")[0]).toContain("  CLAUDE.md");
    expect(edited.split("\n\n")[0]).toContain("  package.json");
  });

  it("writes numenor.json with the language, the pattern and the legacy modules", () => {
    const dir = project({
      "src/old.ts": "export {};\n",
      "src/util/more.tsx": "export {};\n",
      "src/types.d.ts": "export {};\n",
      "src/core/kept.ts": "export {};\n",
    });
    init(dir, [...FLAGS, "--base-branch", "trunk"]);

    expect(JSON.parse(read(dir, "numenor.json"))).toEqual({
      version: 1,
      language: "typescript",
      pattern: "hexagonal",
      baseBranch: "trunk",
      legacyModules: ["src/index.ts", "src/old.ts", "src/util/more.tsx"],
    });
    expect(changed(dir)).not.toContain("src/core/.gitkeep");
  });

  it("writes numenor.json as Prettier formats it", () => {
    const short = project();
    init(short);
    expect(read(short, "numenor.json")).toContain('"legacyModules": ["src/index.ts"]\n');

    const long = project(
      Object.fromEntries(
        ["alpha", "bravo", "charlie", "delta", "echo"].map((name) => [
          `src/${name}_module_with_a_long_name.ts`,
          "export {};\n",
        ]),
      ),
    );
    init(long);
    expect(read(long, "numenor.json")).toContain('"legacyModules": [\n    "src/alpha_module');
  });

  it("pins the tools in devDependencies at the versions of versions.json and adds the script", () => {
    const dir = project();
    init(dir);

    const versions = JSON.parse(read(dir, ".numenor/versions.json")) as Record<string, string>;
    expect(Object.keys(versions).sort()).toEqual([
      "@eslint-community/eslint-plugin-eslint-comments",
      "@eslint/js",
      "dependency-cruiser",
      "eslint",
      "eslint-config-prettier",
      "prettier",
      "typescript-eslint",
    ]);
    const written = JSON.parse(read(dir, "package.json")) as {
      devDependencies: Record<string, string>;
      scripts: Record<string, string>;
    };
    expect(written.devDependencies).toEqual({ ...versions, typescript: "^6.0.3" });
    for (const version of Object.values(versions)) expect(version).toMatch(/^\d+(\.\d+)+$/);
    expect(written.scripts.check).toBe("numenor check");
  });

  it("generates the dependency-cruiser config from the legacy modules", () => {
    const dir = project({ "src/old.ts": "export {};\n" });
    init(dir);

    const config = read(dir, ".numenor/dependency-cruiser.cjs");
    expect(config).toContain('"^(src/index\\\\.ts|src/old\\\\.ts)$"');
    expect(config).toContain("core-not-to-outer-layers");
    expect(read(dir, ".dependency-cruiser.cjs")).toContain(
      'extends: "./.numenor/dependency-cruiser.cjs"',
    );
  });

  it("is a pure function of the kit version and numenor.json", () => {
    const first = project();
    const second = project();
    init(first);
    init(second);

    for (const file of changed(first).filter((name) => name.startsWith(".numenor/"))) {
      expect(read(second, file)).toBe(read(first, file));
    }
  });

  it("starts the project's configs from the kit's", () => {
    const dir = project();
    init(dir);

    expect(read(dir, "eslint.config.js")).toContain('from "./.numenor/eslint.config.js"');
    expect(read(dir, "tsconfig.json")).toBe('{\n  "include": ["**/*"]\n}\n');
    expect(read(dir, ".numenor/tsconfig.json")).toContain('"extends": "../tsconfig.json"');
    expect(read(dir, "prettier.config.js")).toContain("./.numenor/prettier.config.js");
  });

  it("works in a subfolder with its own package.json", () => {
    const dir = repo({
      ".gitignore": "node_modules/\n",
      "README.md": "root\n",
      "tool/package.json": manifest(),
      "tool/node_modules/typescript/package.json": JSON.stringify({ version: "6.0.2" }),
    });
    const npm = fakeNpm();

    const result = init(join(dir, "tool"), FLAGS, npm);

    expect(result.exitCode).toBe(0);
    expect(changed(dir).every((path) => path.startsWith("tool/") || path === "CLAUDE.md")).toBe(
      true,
    );
    expect(read(dir, "CLAUDE.md")).toContain("`tool/docs/coding-standards.md`");
    expect(changed(dir)).toContain("tool/numenor.json");
    expect(npm.calls[0]).toMatch(/npm install \(in .*\/tool\)$/);
  });

  it("reads the installed TypeScript of the repository root for a subfolder", () => {
    const dir = repo({
      ".gitignore": "node_modules/\n",
      "node_modules/typescript/package.json": JSON.stringify({ version: "7.0.0" }),
      "tool/package.json": manifest(),
    });

    expectRefusal(join(dir, "tool"), FLAGS, /TypeScript is 7\.0\.0/);
  });

  it("falls back to the declared range when TypeScript is not installed", () => {
    const dir = repo({ "package.json": manifest("~6.0.0") });
    expect(init(dir).exitCode).toBe(0);
  });
});

describe("numenor init --typescript refusals", () => {
  it("refuses outside a git repository", () => {
    const dir = mkdtempSync(join(tmpdir(), "numenor-init-ts-"));
    temps.push(dir);
    const result = init(dir);

    expect(result).toMatchObject({ exitCode: 1, stdout: "" });
    expect(result.stderr).toContain("not inside a git repository");
  });

  it("refuses uncommitted changes to tracked files", () => {
    const dir = project();
    writeFileSync(join(dir, "src/index.ts"), "export const answer = 43;\n");

    expectRefusal(dir, FLAGS, /uncommitted changes/);
  });

  it("allows the kit's own install in a tracked package.json and lockfile", () => {
    const dir = project({ "package-lock.json": "{}\n" });
    const devDependencies = { "@fredericogon/numenor": "0.0.0", typescript: "^6.0.3" };
    write(dir, {
      "package.json": manifest("^6.0.3", { devDependencies }),
      "package-lock.json": '{ "packages": {} }\n',
    });

    expect(init(dir)).toMatchObject({ exitCode: 0, stderr: "" });
  });

  it("refuses a folder without package.json", () => {
    const dir = repo({ "README.md": "x\n" });

    expectRefusal(dir, FLAGS, /no package\.json/);
  });

  it("refuses a project without typescript in its dependencies", () => {
    const dir = repo({ "package.json": `${JSON.stringify({ name: "x" })}\n` });

    expectRefusal(dir, FLAGS, /does not list `typescript`/);
  });

  it("refuses TypeScript 6.1 and 7, with the reason of ADR 0009", () => {
    for (const version of ["6.1.0", "7.0.2"]) {
      const dir = project({}, version);

      expectRefusal(dir, FLAGS, new RegExp(`TypeScript is ${version.replaceAll(".", "\\.")}`));
      expect(init(dir).stderr).toContain("typescript-eslint does not support TypeScript 7 yet");
      expect(init(dir).stderr).toContain("typescript <6.1");
    }
  });

  it("refuses a declared TypeScript 7 that is not installed", () => {
    const dir = repo({ "package.json": manifest("^7.0.0") });

    expectRefusal(dir, FLAGS, /TypeScript is \^7\.0\.0/);
  });

  it("refuses when numenor.json exists", () => {
    const dir = project({ "numenor.json": "{}\n" });

    expectRefusal(dir, FLAGS, /already adopted/);
  });

  it("refuses a package.json that is not a JSON object", () => {
    const dir = repo({ "package.json": "[]\n" });

    expectRefusal(dir, FLAGS, /package\.json is not a plain JSON object/);
  });

  it("refuses an ESLint config in the legacy format", () => {
    const dir = project({ ".eslintrc.json": "{}\n" });

    expectRefusal(dir, FLAGS, /\.eslintrc\.json.*legacy format/);
  });

  it("refuses an ESLint config in package.json", () => {
    const dir = project({ "package.json": manifest("^6.0.3", { eslintConfig: {} }) });

    expectRefusal(dir, FLAGS, /eslintConfig.*legacy format/);
  });

  it("refuses a flat ESLint config it cannot extend", () => {
    for (const [file, text] of [
      ["eslint.config.js", "module.exports = [];\n"],
      ["eslint.config.js", "const config = [];\nexport default config;\n"],
      ["eslint.config.js", "export default compat.config({});\n"],
      ["eslint.config.ts", "export default [];\n"],
      ["eslint.config.cjs", "module.exports = [];\n"],
    ] as [string, string][]) {
      const dir = project({ [file]: text });

      expectRefusal(dir, FLAGS, new RegExp(`${file.replaceAll(".", "\\.")} is a flat`));
    }
  });

  it("refuses a dependency-cruiser config that already extends another", () => {
    const dir = project({ ".dependency-cruiser.cjs": 'module.exports = { extends: "x" };\n' });

    expectRefusal(dir, FLAGS, /already has an `extends`/);
  });

  it("refuses an unknown flag, a missing pattern and both languages", () => {
    const dir = project();

    expectRefusal(dir, ["init", "--typescript"], /missing --pattern/);
    expectRefusal(dir, [...FLAGS, "--package", "myapp"], /unknown argument: --package/);
    expectRefusal(dir, ["init", "--typescript", "--python", "--pattern", "hexagonal"], /together/);
    expectRefusal(dir, ["init", "--typescript", "--pattern", "light"], /unsupported pattern/);
  });

  it("reports an npm install failure after the files were written", () => {
    const dir = project();
    const result = init(dir, FLAGS, fakeNpm(1));

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("`npm install` failed");
    expect(result.stderr).toContain("npm ERR! offline");
  });
});

describe("numenor init --typescript on a project with its own configs", () => {
  it("extends a flat ESLint config and keeps its settings", () => {
    const own = `import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["build/"] },
  { rules: { "no-console": "error" } },
);
`;
    const dir = project({ "eslint.config.js": own });
    init(dir);

    const text = read(dir, "eslint.config.js");
    expect(text).toContain('import numenor from "./.numenor/eslint.config.js";');
    expect(text).toContain("tseslint.config(\n  ...numenor,\n  { ignores:");
    expect(text).toContain('{ rules: { "no-console": "error" } }');
    expect(changed(dir)).not.toContain("eslint.config.js.new");
  });

  it("leaves a tsconfig that sets its own include untouched", () => {
    const own = `{
  // the project's own
  "compilerOptions": { "module": "nodenext", "strict": false },
  "include": ["src"]
}
`;
    const dir = project({ "tsconfig.json": own });
    init(dir);

    expect(read(dir, "tsconfig.json")).toBe(own);
  });

  it("extends an existing Prettier config and dependency-cruiser config", () => {
    const dir = project({
      "prettier.config.js": "export default { semi: false };\n",
      ".dependency-cruiser.cjs": "module.exports = {\n  forbidden: [],\n};\n",
    });
    init(dir);

    expect(read(dir, "prettier.config.js")).toBe(
      'import numenor from "./.numenor/prettier.config.js";\n\nexport default { ...numenor, semi: false };\n',
    );
    expect(read(dir, ".dependency-cruiser.cjs")).toBe(
      'module.exports = {\n  extends: "./.numenor/dependency-cruiser.cjs",\n  forbidden: [],\n};\n',
    );
  });

  it("leaves a Prettier config it cannot extend alone and says so", () => {
    const dir = project({ ".prettierrc.json": '{ "semi": false }\n' });
    const result = init(dir);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(".prettierrc.json");
    expect(changed(dir)).not.toContain("prettier.config.js");
    expect(read(dir, ".prettierrc.json")).toBe('{ "semi": false }\n');
  });

  it("keeps a project's own check script and says so", () => {
    const dir = project({ "package.json": manifest("^6.0.3", { scripts: { check: "tsc" } }) });
    const result = init(dir);

    const written = JSON.parse(read(dir, "package.json")) as { scripts: Record<string, string> };
    expect(written.scripts.check).toBe("tsc");
    expect(result.stdout).toContain('"check" script');
  });

  it("does not change a config that already extends the kit's", () => {
    const dir = project();
    init(dir);
    const before = read(dir, "tsconfig.json");

    expect(spellOutInclude(before, "tsconfig.json")).toBe(before);
    expect(extendEslintConfig(read(dir, "eslint.config.js"), "eslint.config.js")).toBe(
      read(dir, "eslint.config.js"),
    );
  });
});

describe("config editing", () => {
  it("spells out the default include only when the tsconfig sets none", () => {
    expect(spellOutInclude("{}", "t")).toBe('{\n  "include": ["**/*"]\n}');
    expect(spellOutInclude('{\n  "compilerOptions": {}\n}', "t")).toBe(
      '{\n  "include": ["**/*"],\n  "compilerOptions": {}\n}',
    );
    for (const kept of [
      '{ "include": ["src"] }',
      '{ "files": ["a.ts"] }',
      '{ "extends": "base" }',
    ]) {
      expect(spellOutInclude(kept, "t")).toBe(kept);
    }
    expect(() => spellOutInclude("[]", "t")).toThrow(/not a JSON object/);
  });

  it("removes the kit's tsconfig that 0.3.0 put in extends", () => {
    expect(
      unextendTsconfig('{\n  "extends": "./.numenor/tsconfig.json",\n  "include": ["src"]\n}'),
    ).toBe('{\n  "include": ["src"]\n}');
    expect(unextendTsconfig('{ "extends": ["base", "./.numenor/tsconfig.json"] }')).toBe(
      '{ "extends": ["base"] }',
    );
    expect(unextendTsconfig('{ "extends": ["./.numenor/tsconfig.json", "base"] }')).toBe(
      '{ "extends": ["base"] }',
    );
    expect(unextendTsconfig('{ "include": ["src"] }')).toBe('{ "include": ["src"] }');
  });

  it("puts the kit's ESLint config first in each supported form", () => {
    const lead = 'import numenor from "./.numenor/eslint.config.js";\n\n';
    expect(extendEslintConfig("export default [];\n", "e")).toBe(
      `${lead}export default [...numenor];\n`,
    );
    expect(extendEslintConfig("export default [{ a: 1 }];\n", "e")).toBe(
      `${lead}export default [...numenor, { a: 1 }];\n`,
    );
    expect(extendEslintConfig("export default defineConfig([\n  { a: 1 },\n]);\n", "e")).toBe(
      `${lead}export default defineConfig([\n  ...numenor,\n  { a: 1 },\n]);\n`,
    );
    expect(extendEslintConfig("export default defineConfig({ a: 1 });\n", "e")).toBe(
      `${lead}export default defineConfig(...numenor, { a: 1 });\n`,
    );
  });

  it("extends Prettier and dependency-cruiser configs only in the forms it understands", () => {
    expect(extendPrettierConfig("export default {};\n")).toContain("{ ...numenor }");
    expect(extendPrettierConfig("module.exports = {};\n")).toBeUndefined();
    expect(extendDependencyCruiserConfig("module.exports = {};\n", "d")).toBe(
      'module.exports = { extends: "./.numenor/dependency-cruiser.cjs" };\n',
    );
    expect(() => extendDependencyCruiserConfig("export default {};\n", "d")).toThrow(
      /cannot be extended/,
    );
  });
});

describe("numenor init --typescript when the check fails", () => {
  /** Every command passes, except the one that has `arg` among its arguments. */
  function failing(arg: string) {
    const base = fakeNpm();
    const runner: ProcessRunner = {
      run: (command, args, cwd) =>
        args.includes(arg)
          ? { exitCode: 1, stdout: "", stderr: "" }
          : base.runner.run(command, args, cwd),
    };
    return { runner, calls: base.calls };
  }
  const withTests = () =>
    project({ "package.json": manifest("^6.0.3", { scripts: { test: "vitest run" } }) });

  it("gives the test script's causes when only `npm test` fails", () => {
    const result = init(withTests(), FLAGS, failing("test"));

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("npm test (exit code 1)");
    expect(result.stdout).toContain("a `test` script that fails");
    expect(result.stdout).not.toContain("an ESLint config");
    expect(
      result.stdout.slice(result.stdout.indexOf("Númenor adopted (TypeScript).")),
    ).not.toContain("base branch");
  });

  it("says how to fix a missing base branch, and nothing about steps that passed", () => {
    const dir = withTests();
    sh(dir, "git", "branch", "-m", "trunk");

    const result = init(dir);

    expect(result.stdout).toContain('loosening guard (base branch "main" not found)');
    expect(result.stdout).toContain("git branch main");
    expect(result.stdout).not.toContain("a `test` script that fails");
    expect(result.stdout).not.toContain("an ESLint config");
  });

  it("gives the ESLint cause when only ESLint fails", () => {
    const result = init(withTests(), FLAGS, failing("--pass-on-unpruned-suppressions"));

    expect(result.stdout).toContain("an ESLint config");
    expect(result.stdout).not.toContain("a `test` script that fails");
  });

  it("prints the absolute check log path when init's check fails in a subfolder", () => {
    const dir = repo({
      ".gitignore": "node_modules/\n",
      "README.md": "root\n",
      "tool/package.json": manifest("^6.0.3", { scripts: { test: "vitest run" } }),
    });
    const sub = join(dir, "tool");
    const result = init(sub, FLAGS, failing("test"));
    const expectedLog = join(realpathSync(sub), "node_modules/.cache/numenor/check.log");

    expect(result.exitCode).toBe(0);
    expect(isAbsolute(expectedLog)).toBe(true);
    expect(result.stdout).toContain(`Full output: ${expectedLog}\n`);
    expect(result.stdout).toContain(`see ${expectedLog} for the full output.`);
    expect(existsSync(expectedLog)).toBe(true);
  });

  it("prints the check step lines before the summary and writes the check log", () => {
    const dir = project();
    const base = fakeNpm();
    const runner: ProcessRunner = {
      run(command, args, cwd) {
        if (args.includes("eslint")) {
          return { exitCode: 0, stdout: "eslint passing warning\n", stderr: "" };
        }
        return base.runner.run(command, args, cwd);
      },
    };
    const result = main(FLAGS, {
      version: "0.0.0",
      cwd: dir,
      ports: { runner, clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(0);
    const checkSection = [
      "passed   .numenor/ is up to date (0.0 s)",
      "passed   prettier --check (0.0 s)",
      "passed   eslint (0.0 s)",
      "passed   tsc --noEmit (0.0 s)",
      "passed   depcruise (0.0 s)",
      "skipped  npm test (package.json has no `test` script)",
      "passed   lint baseline has no stale entries (0.0 s)",
      "passed   format baseline has no stale entries (0.0 s)",
      "passed   type baseline has no stale entries (0.0 s)",
      "passed   module placement (0.0 s)",
      'skipped  loosening guard (on base branch "main")',
      "",
      "Finished in 0.0 s.",
      "All 9 steps passed, 2 skipped.",
      "Full output: node_modules/.cache/numenor/check.log",
      "",
      "Númenor adopted (TypeScript).",
    ].join("\n");
    expect(result.stdout.startsWith(checkSection)).toBe(true);
    expect(result.stdout).not.toContain("eslint passing warning");
    expect(result.stdout).not.toContain("Warning:");

    const log = read(dir, "node_modules/.cache/numenor/check.log");
    expect(log).toContain("eslint passing warning\n");
    expect(log).toContain("All 9 steps passed, 2 skipped.\n");
  });
});

describe("numenor init --typescript guidance, pages and ADR", () => {
  it("copies the principles, TypeScript and hexagonal pages and no Python page", () => {
    const dir = project();
    init(dir);

    for (const page of ["principles.md", "typescript.md", "architecture/hexagonal.md"]) {
      expect(read(dir, `.numenor/pages/${page}`)).toBe(read(process.cwd(), `kit/pages/${page}`));
    }
    expect(() => read(dir, ".numenor/pages/python.md")).toThrow();
  });

  it("links the pages from the standards page and adds the guidance section", () => {
    const dir = project();
    init(dir);

    const standards = read(dir, "docs/coding-standards.md");
    expect(standards).toContain("../.numenor/pages/typescript.md");
    expect(standards).not.toContain("python.md");
    expect(read(dir, "CLAUDE.md")).toContain("`docs/coding-standards.md`");
  });

  it("writes an adoption ADR that names the TypeScript tools", () => {
    const dir = project();
    init(dir);

    const adr = read(dir, "docs/adr/0001-adopt-numenor.md");
    for (const tool of ["ESLint", "Prettier", "tsc", "dependency-cruiser"]) {
      expect(adr).toContain(tool);
    }
    expect(adr).not.toMatch(/Ruff|basedpyright|pytest/);
  });
});
