import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { looseningFingerprint } from "../src/core/loosening.ts";
import type { ProcessRunner, RunResult } from "../src/core/ports.ts";
import { typescriptLoosenings } from "../src/core/languages/typescript/loosening.ts";
import { findTypescriptSuppressions } from "../src/core/languages/typescript/loosening.ts";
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

const runner: ProcessRunner = {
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

function run(dir: string, ...args: string[]) {
  return main(args, { version: "0.0.0", cwd: dir, ports: { runner } });
}

/** An adopted TypeScript project on main, with a feature branch checked out. */
function adoptedOnBranch(extra: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "numenor-loosen-ts-"));
  temps.push(dir);
  sh(dir, "git", "init", "-q", "-b", "main");
  sh(dir, "git", "config", "user.email", "t@example.com");
  sh(dir, "git", "config", "user.name", "t");
  write(dir, {
    ".gitignore": "node_modules/\n",
    "package.json": `${JSON.stringify({ name: "myapp", private: true, scripts: { test: "true" }, devDependencies: { typescript: "^6.0.3" } }, null, 2)}\n`,
    "node_modules/typescript/package.json": JSON.stringify({ version: "6.0.3" }),
    "src/index.ts": "export const answer = 42;\n",
    ...extra,
  });
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", "start");
  expect(run(dir, "init", "--typescript", "--pattern", "hexagonal").exitCode).toBe(0);
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", "adopt");
  sh(dir, "git", "checkout", "-q", "-b", "feature");
  return dir;
}

function expectLoosening(dir: string, text: string, wholeCheckPasses = true): void {
  const failed = run(dir, "check");
  expect(failed.exitCode).toBe(1);
  expect(failed.stdout).toContain("loosening guard: FAILED");
  expect(failed.stdout).toContain(text);
  const approved = run(dir, "approve-loosening", "--reason", "needed");
  if (approved.exitCode !== 0) throw new Error(approved.stderr);
  expect(approved.exitCode).toBe(0);
  const passed = run(dir, "check");
  expect(passed.stdout).toContain("passed   loosening guard");
  expect(readFileSync(join(dir, "node_modules/.cache/numenor/check.log"), "utf8")).toContain(
    "loosening(s) approved in docs/adr/",
  );
  if (wholeCheckPasses) expect(passed.exitCode).toBe(0);
}

describe("the loosening guard on a TypeScript project", { timeout: 30_000 }, () => {
  it("catches a changed kit-owned file without a version change using the standard text", () => {
    const dir = adoptedOnBranch();
    const path = join(dir, ".numenor/tsconfig.json");
    writeFileSync(path, readFileSync(path, "utf8").replace('"strict": true', '"strict": false'));
    const failed = run(dir, "check");
    expect(failed.exitCode).toBe(1);
    expect(failed.stdout).toContain(
      [
        'loosening guard: FAILED. Standards were loosened compared with base branch "main":',
        "  kit file: changed .numenor/tsconfig.json",
        'Undo the loosening (only a human approves deliberate loosenings with `numenor approve-loosening --reason "<why>"`).',
      ].join("\n"),
    );
  });

  it("explains a mixed upgrade on a TypeScript branch, collapses .numenor/ edits, and keeps suppressions and pre-existing approvals working", () => {
    const dir = adoptedOnBranch();
    const readmePath = join(dir, ".numenor/README.md");
    writeFileSync(
      readmePath,
      readFileSync(readmePath, "utf8").replace("Númenor 0.0.0", "Númenor 0.5.0"),
    );
    const eslintPath = join(dir, ".numenor/eslint.config.js");
    writeFileSync(eslintPath, `${readFileSync(eslintPath, "utf8")}\n// upgraded\n`);

    // Upgrade-only branch passes the loosening guard.
    expect(run(dir, "check").stdout).toContain("passed   loosening guard");

    // Adding one changed source file makes it a mixed branch with only .numenor/ loosenings.
    write(dir, { "src/core/feature.ts": "export const value = 1;\n" });
    const mixed = run(dir, "check");
    expect(mixed.exitCode).toBe(1);
    expect(mixed.stdout).toContain(
      [
        'loosening guard: FAILED. This branch upgrades Númenor from 0.0.0 to 0.5.0 compared with base branch "main" and also changes another file: src/core/feature.ts.',
        "Put the upgrade on a branch of its own, merge it first, then bring this branch up to date.",
        "  .numenor/: 2 files changed",
      ].join("\n"),
    );
    expect(mixed.stdout).not.toContain("kit file: changed .numenor/README.md");
    expect(mixed.stdout).not.toContain("kit file: changed .numenor/eslint.config.js");
    expect(mixed.stdout).not.toContain("Undo ");
    expect(mixed.stdout).toContain("  loosening guard (2 unapproved)");

    // An approval recorded before this change (fingerprinting the individual kit file entries) is still accepted.
    const preExistingFp = looseningFingerprint([
      "kit file: changed .numenor/README.md",
      "kit file: changed .numenor/eslint.config.js",
    ]);
    write(dir, {
      "docs/adr/0002-loosen-mixed.md": `# Loosen\n\nNúmenor-loosening: ${preExistingFp}\n`,
    });
    expect(run(dir, "check").stdout).toContain("passed   loosening guard");
    rmSync(join(dir, "docs/adr/0002-loosen-mixed.md"));

    // Adding a suppression lists it on its own line with undo advice, and >3 files names the first 3.
    write(dir, {
      "src/core/feature.ts": "// @ts-ignore\nexport const value = 1;\n",
      "src/core/a.ts": "export const a = 1;\n",
      "src/core/b.ts": "export const b = 2;\n",
      "src/core/c.ts": "export const c = 3;\n",
    });
    const withSuppression = run(dir, "check");
    expect(withSuppression.exitCode).toBe(1);
    expect(withSuppression.stdout).toContain(
      [
        'loosening guard: FAILED. This branch upgrades Númenor from 0.0.0 to 0.5.0 compared with base branch "main" and also changes other files: src/core/a.ts, src/core/b.ts, src/core/c.ts, and 1 more.',
        "Put the upgrade on a branch of its own, merge it first, then bring this branch up to date.",
        "  .numenor/: 2 files changed",
        '  suppression: added src/core/feature.ts "// @ts-ignore"',
        'Undo the other loosening (only a human approves deliberate loosenings with `numenor approve-loosening --reason "<why>"`).',
      ].join("\n"),
    );
    expect(withSuppression.stdout).toContain("  loosening guard (3 unapproved)");

    // approve-loosening still records the individual loosenings and makes the guard pass.
    const approved = run(dir, "approve-loosening", "--reason", "mixed branch approved");
    expect(approved.exitCode).toBe(0);
    expect(approved.stdout).toContain("kit file: changed .numenor/README.md");
    expect(approved.stdout).toContain('suppression: added src/core/feature.ts "// @ts-ignore"');
    expect(run(dir, "check").stdout).toContain("passed   loosening guard");
  });

  it("catches a changed kit-owned devDependency", () => {
    const dir = adoptedOnBranch();
    const path = join(dir, "package.json");
    const pkg = JSON.parse(readFileSync(path, "utf8")) as {
      devDependencies: Record<string, string>;
    };
    pkg.devDependencies.eslint = "9.0.0";
    writeFileSync(path, JSON.stringify(pkg, null, 2));
    expect(run(dir, "check").stdout).toContain("package.json: changed kit devDependency eslint");
  });

  it("catches a grown legacy list and approves it", () => {
    const dir = adoptedOnBranch();
    write(dir, { "src/old.ts": "export {};\n" });
    const path = join(dir, "numenor.json");
    const settings = JSON.parse(readFileSync(path, "utf8")) as { legacyModules: string[] };
    settings.legacyModules.push("src/old.ts");
    writeFileSync(path, JSON.stringify(settings, null, 2));
    expectLoosening(dir, "architecture baseline: added src/old.ts", false);
  });

  it("catches a relaxed rule in the project's eslint config and passes once approved", () => {
    const dir = adoptedOnBranch();
    write(dir, {
      "eslint.config.js": readFileSync(join(dir, "eslint.config.js"), "utf8").replace(
        "export default [...numenor]",
        'export default [...numenor, { rules: { "no-console": "off" } }]',
      ),
    });
    expectLoosening(dir, 'eslint config: lowered no-console from "error" to "off"');
  });

  it("does not flag a rule override that only tightens", () => {
    const dir = adoptedOnBranch();
    write(dir, {
      "eslint.config.js": readFileSync(join(dir, "eslint.config.js"), "utf8").replace(
        "export default [...numenor]",
        'export default [...numenor, { rules: { complexity: ["error", 5] } }]',
      ),
      "tsconfig.json": `{ "include": ["**/*"], "compilerOptions": { "noUnusedLocals": true } }\n`,
    });
    expect(run(dir, "check").stdout).not.toContain("loosening guard: FAILED");
  });

  it("catches a file excluded in the project's tsconfig, but not a relaxed option", () => {
    const dir = adoptedOnBranch();
    write(dir, {
      "tsconfig.json": `{\n  // comment\n  "include": ["**/*"],\n  "compilerOptions": { "strictNullChecks": false, },\n}\n`,
    });
    // The kit's check config sets its options after the project's, so this relaxes nothing.
    expect(run(dir, "check").stdout).not.toContain("loosening guard: FAILED");
    write(dir, {
      "tsconfig.json": `{\n  "include": ["**/*"],\n  "exclude": ["src/core/hard.ts"]\n}\n`,
    });
    expectLoosening(dir, 'tsconfig.json: added exclude "src/core/hard.ts"');
  });

  it.each([
    ["// eslint-disable-next-line no-console -- logging for the demo", "eslint-disable-next-line"],
    ["// @ts-ignore", "@ts-ignore"],
    ["/* eslint-disable no-console -- legacy */", "eslint-disable no-console"],
  ])("catches a suppression comment: %s", (comment, expected) => {
    const dir = adoptedOnBranch();
    write(dir, { "src/core/a.ts": `${comment}\nexport const a = 1;\n` });
    const failed = run(dir, "check");
    expect(failed.stdout).toContain("suppression: added src/core/a.ts");
    expect(failed.stdout).toContain(expected);
  });

  it("passes and approves a suppression", () => {
    const dir = adoptedOnBranch();
    write(dir, { "src/core/a.ts": "// @ts-nocheck\nexport const a = 1;\n" });
    expectLoosening(dir, 'suppression: added src/core/a.ts "// @ts-nocheck"');
  });

  it("does not flag moving or removing a suppression", () => {
    const dir = adoptedOnBranch();
    write(dir, { "src/core/a.ts": "// @ts-ignore\nexport const a = 1;\n" });
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "on main");
    sh(dir, "git", "checkout", "-q", "main");
    sh(dir, "git", "merge", "-q", "feature");
    sh(dir, "git", "checkout", "-q", "-b", "other");
    write(dir, {
      "src/core/a.ts": "export const a = 1;\n",
      "src/core/b.ts": "export const b = 1;\n// @ts-ignore\n",
    });
    expect(run(dir, "check").stdout).toContain("suppression: added src/core/b.ts");
    write(dir, { "src/core/b.ts": "export const b = 1;\n" });
    expect(run(dir, "check").stdout).not.toContain("loosening guard: FAILED");
    write(dir, { "src/core/a.ts": "export const x = 1;\n// @ts-ignore\n", "src/core/b.ts": "" });
    expect(run(dir, "check").stdout).not.toContain("suppression: added");
  });
});

describe("typescriptLoosenings with in-memory files", () => {
  const read = (files: Record<string, string>) => (path: string) => files[path];

  it("reports grown lint, type and format baselines by file and rule", () => {
    const base = {
      "eslint-suppressions.json": '{"src/a.ts":{"no-console":{"count":1}}}',
      ".numenor-baseline/types.json": '{"files":{"src/a.ts":{"TS2322":1}}}',
      ".prettierignore": "# >>> numenor baseline x\nsrc/a.ts\n# <<< numenor baseline\n",
    };
    const current = {
      "eslint-suppressions.json": '{"src/a.ts":{"no-console":{"count":2}}}',
      ".numenor-baseline/types.json": '{"files":{"src/a.ts":{"TS2322":2}}}',
      ".prettierignore": "# >>> numenor baseline x\nsrc/a.ts\nsrc/b.ts\n# <<< numenor baseline\n",
    };
    expect(typescriptLoosenings(read(base), read(current), [], false)).toEqual([
      "lint baseline: added src/a.ts no-console (#2)",
      "format baseline: added src/b.ts",
      "type baseline: added src/a.ts TS2322 (#2)",
    ]);
  });

  it("does not count shrunk baselines, and allows baseline growth in an upgrade", () => {
    const base = { "eslint-suppressions.json": '{"src/a.ts":{"no-console":{"count":2}}}' };
    const current = { "eslint-suppressions.json": '{"src/a.ts":{"no-console":{"count":1}}}' };
    expect(typescriptLoosenings(read(base), read(current), [], false)).toEqual([]);
    expect(typescriptLoosenings(read(current), read(base), [".numenor/x"], true)).toEqual([]);
  });
});

describe("findTypescriptSuppressions", () => {
  it("finds each kind of comment with its text", () => {
    const source = [
      "// eslint-disable-next-line foo -- because",
      "/* eslint-disable bar */",
      "x(); // @ts-expect-error  with   reason",
      "/** @ts-nocheck */",
      "const s = 1; // plain comment",
    ].join("\n");
    expect(findTypescriptSuppressions(source)).toEqual([
      "// eslint-disable-next-line foo -- because",
      "/* eslint-disable bar */",
      "// @ts-expect-error with reason",
      "/** @ts-nocheck */",
    ]);
  });
});
