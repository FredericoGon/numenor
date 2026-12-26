import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { debtReport } from "../src/core/debt-report.ts";
import type { FileSystem, Ports, ProcessRunner, RunResult } from "../src/core/ports.ts";
import { LANGUAGES } from "../src/core/languages/registry.ts";
import type { TypescriptSettings } from "../src/core/languages/typescript/settings.ts";
import {
  addNewTypescriptViolations,
  findStaleTypescript,
  parseTscOutput,
  recordTypescriptBaselines,
  runEslintStep,
  shrinkTypescriptBaselines,
  uncoveredErrors,
  uncoveredTscLines,
} from "../src/core/languages/typescript/baselines.ts";
import { main } from "../src/entrypoints/main.ts";

/** Output of the real tools (eslint 10.17, prettier 3.10, tsc 6.0) on a throwaway project. */
const TSC_OUTPUT = [
  "src/core/bad.ts(1,14): error TS2322: Type 'string' is not assignable to type 'number'.",
  "src/core/bad.ts(2,14): error TS2322: Type 'string' is not assignable to type 'number'.",
  "src/core/bad.ts(3,14): error TS2322: Type 'number' is not assignable to type 'string'.",
  "",
].join("\n");
const ESLINT_SUPPRESSIONS =
  '{\n  "src/core/bad.ts": {\n    "@typescript-eslint/no-unused-vars": {\n      "count": 1\n    },\n    "no-var": {\n      "count": 1\n    }\n  }\n}';

/** Output of the real tsc when its configuration is broken. */
const CONFIG_ERRORS = JSON.parse(
  readFileSync(join(import.meta.dirname, "fixtures/tsc-config-errors.json"), "utf8"),
) as Record<
  "missingKitConfig" | "missingProjectConfig" | "noInputs" | "removedOption" | "unknownOption",
  RunResult
>;

/** Output of the real tsc on syntax errors, and on a type error in the same range of codes. */
const SYNTAX_ERRORS = JSON.parse(
  readFileSync(join(import.meta.dirname, "fixtures/tsc-syntax-errors.json"), "utf8"),
) as Record<"syntax" | "jsx" | "typeOnlyImport", Record<"measured" | "parsed", RunResult>>;

const ROOT = "/repo";
type Counts = Record<string, Record<string, { count: number }>>;

function memoryFs(files: Record<string, string>): FileSystem & { files: Map<string, string> } {
  const map = new Map(Object.entries(files).map(([path, text]) => [`${ROOT}/${path}`, text]));
  const isDir = (p: string) => [...map.keys()].some((key) => key.startsWith(`${p}/`));
  return {
    files: map,
    exists: (p) => map.has(p) || isDir(p),
    isDirectory: isDir,
    readDirectory: (p) => [
      ...new Set(
        [...map.keys()]
          .filter((key) => key.startsWith(`${p}/`))
          .map((key) => key.slice(p.length + 1).split("/")[0] ?? ""),
      ),
    ],
    readText(p) {
      const text = map.get(p);
      if (text === undefined) throw new Error(`no such file: ${p}`);
      return text;
    },
    writeText: (p, text) => void map.set(p, text),
    realPath: (p) => p,
    remove: (p) => void map.delete(p),
    copyToTempDir: (src) => `${src}.tmp`,
    removeDirectory: () => undefined,
  };
}

/** The tools' answers by command, in the order of the calls; every call is recorded. */
function scripted(
  answers: Record<string, RunResult | ((fs: FileSystem) => RunResult)>,
  fs: FileSystem,
) {
  const calls: string[] = [];
  const runner: ProcessRunner = {
    run(command, args) {
      const line = `${command} ${args.join(" ")}`;
      calls.push(line);
      const key = Object.keys(answers).find((name) => line.includes(name));
      // Without an answer of its own, the parse-only run of tsc finds no syntax error.
      const parseOnly = line.includes("--noCheck") && key !== "--noCheck";
      const answer = key === undefined || parseOnly ? undefined : answers[key];
      if (answer === undefined) return { exitCode: 0, stdout: "", stderr: "" };
      return typeof answer === "function" ? answer(fs) : answer;
    },
  };
  return { runner, calls };
}

const SETTINGS: TypescriptSettings = {
  version: 1,
  language: "typescript",
  pattern: "hexagonal",
  baseBranch: "main",
  legacyModules: ["src/old.ts"],
};

function portsOf(fs: FileSystem, runner: ProcessRunner): Ports {
  return {
    fs,
    runner,
    output: { isTerminal: false, write: () => undefined, writeError: () => undefined },
    clock: { now: () => 0 },
    git: { topLevel: (cwd: string) => cwd } as Ports["git"],
    languages: LANGUAGES,
    kit: () => ({
      eslintConfig: "",
      tsconfig: "",
      prettierConfig: "",
      pages: {},
      guidanceSection: "",
      standardsLinkBlock: "",
      versions: {},
    }),
  };
}

describe("TypeScript baselines (core, in-memory)", () => {
  it("counts tsc error codes per file", () => {
    expect(parseTscOutput(TSC_OUTPUT)).toEqual({
      "src/core/bad.ts": { TS2322: 3 },
    });
    expect(parseTscOutput("error TS5083: Cannot read file 'tsconfig.json'.\n")).toEqual({
      "": { TS5083: 1 },
    });
  });

  it("lists only the errors the baseline does not cover", () => {
    const baseline = { "src/a.ts": { TS2322: 2 } };
    expect(uncoveredErrors(baseline, { "src/a.ts": { TS2322: 2 } })).toEqual([]);
    expect(uncoveredErrors(baseline, { "src/a.ts": { TS2322: 3, TS2345: 1 } })).toEqual([
      { file: "src/a.ts", code: "TS2322", extra: 1 },
      { file: "src/a.ts", code: "TS2345", extra: 1 },
    ]);
    expect(uncoveredErrors(baseline, { "src/b.ts": { TS2322: 1 } })).toEqual([
      { file: "src/b.ts", code: "TS2322", extra: 1 },
    ]);
  });

  it("extracts tsc lines for uncovered file/code pairs, including continuation lines and fileless errors", () => {
    const output = [
      "src/core/covered.ts(1,14): error TS2322: Type 'string' is not assignable to type 'number'.",
      "  Continuation of covered error.",
      ".\\src\\core\\bad.ts(6,14): error TS2322: Type 'Source' is not assignable to type 'Target'.",
      "  The types of 'nested.port' are incompatible between these types.",
      "    Type 'string' is not assignable to type 'number'.",
      "error TS5058: The specified path does not exist: 'missing.json'.",
      "Unindented trailing note.",
      "  Indented line after non-error note.",
      "",
    ].join("\n");

    expect(
      uncoveredTscLines(output, [
        { file: "src/core/bad.ts", code: "TS2322", extra: 1 },
        { file: "", code: "TS5058", extra: 1 },
      ]),
    ).toEqual([
      ".\\src\\core\\bad.ts(6,14): error TS2322: Type 'Source' is not assignable to type 'Target'.",
      "  The types of 'nested.port' are incompatible between these types.",
      "    Type 'string' is not assignable to type 'number'.",
      "error TS5058: The specified path does not exist: 'missing.json'.",
    ]);
  });

  it("records the three baselines from the tools' output", () => {
    const fs = memoryFs({ ".prettierignore": "dist/\n" });
    const { runner, calls } = scripted(
      {
        "--suppress-all": (f) => {
          f.writeText(`${ROOT}/eslint-suppressions.json`, ESLINT_SUPPRESSIONS);
          return { exitCode: 0, stdout: "", stderr: "" };
        },
        "--list-different": { exitCode: 1, stdout: "src/core/ugly.ts\npackage.json\n", stderr: "" },
        "tsc --noEmit": { exitCode: 2, stdout: TSC_OUTPUT, stderr: "" },
      },
      fs,
    );

    const counts = recordTypescriptBaselines(portsOf(fs, runner), ROOT);

    expect(counts).toEqual({ lint: 2, format: 2, types: 3 });
    expect(fs.readText(`${ROOT}/eslint-suppressions.json`)).toBe(`${ESLINT_SUPPRESSIONS}\n`);
    expect(fs.readText(`${ROOT}/.prettierignore`)).toBe(
      [
        "dist/",
        "eslint-suppressions.json",
        "# >>> numenor baseline (managed by numenor: `numenor baseline --shrink`)",
        "package.json",
        "src/core/ugly.ts",
        "# <<< numenor baseline",
        "",
      ].join("\n"),
    );
    expect(JSON.parse(fs.readText(`${ROOT}/.numenor-baseline/types.json`))).toEqual({
      files: { "src/core/bad.ts": { TS2322: 3 } },
    });
    expect(calls.find((call) => call.includes("--list-different"))).toContain(
      "--ignore-path .numenor-prettierignore.tmp",
    );
    expect(fs.exists(`${ROOT}/.numenor-prettierignore.tmp`)).toBe(false);
  });

  it("measures the format baseline without the marked block", () => {
    const fs = memoryFs({
      ".prettierignore":
        "dist/\n# >>> numenor baseline (managed by numenor: `numenor baseline --shrink`)\nsrc/a.ts\n# <<< numenor baseline\n",
    });
    let seen = "";
    const { runner } = scripted(
      {
        "--list-different": (f) => {
          seen = f.readText(`${ROOT}/.numenor-prettierignore.tmp`);
          return { exitCode: 0, stdout: "", stderr: "" };
        },
      },
      fs,
    );

    const stale = findStaleTypescript(portsOf(fs, runner), ROOT, "format");

    expect(seen).toBe("dist/\n");
    expect(stale.stale).toEqual([{ kind: "format", file: "src/a.ts" }]);
  });

  it("finds stale entries in all three baselines and shrinks them", () => {
    const fs = memoryFs({
      ".prettierignore":
        "# >>> numenor baseline (managed by numenor: `numenor baseline --shrink`)\nsrc/a.ts\nsrc/b.ts\n# <<< numenor baseline\n",
      ".numenor-baseline/types.json": JSON.stringify({
        files: { "src/a.ts": { TS2322: 3, TS2345: 1 } },
      }),
      "eslint-suppressions.json": ESLINT_SUPPRESSIONS,
    });
    const { runner } = scripted(
      {
        "--prune-suppressions": (f) => {
          f.writeText(
            `${ROOT}/eslint-suppressions.pruned.tmp.json`,
            '{\n  "src/core/bad.ts": {\n    "no-var": {\n      "count": 1\n    }\n  }\n}',
          );
          return { exitCode: 0, stdout: "", stderr: "" };
        },
        "--list-different": { exitCode: 1, stdout: "src/b.ts\n", stderr: "" },
        "tsc --noEmit": {
          exitCode: 2,
          stdout: "src/a.ts(1,1): error TS2322: x\nsrc/a.ts(2,1): error TS2322: x\n",
          stderr: "",
        },
      },
      fs,
    );
    const ports = portsOf(fs, runner);

    expect(findStaleTypescript(ports, ROOT, "lint").stale).toEqual([
      { kind: "lint", file: "src/core/bad.ts", rule: "@typescript-eslint/no-unused-vars" },
    ]);
    expect(findStaleTypescript(ports, ROOT, "format").stale).toEqual([
      { kind: "format", file: "src/a.ts" },
    ]);
    expect(findStaleTypescript(ports, ROOT, "types").stale.map((entry) => entry.rule)).toEqual([
      "TS2322",
      "TS2345",
    ]);
    expect(fs.readText(`${ROOT}/eslint-suppressions.json`)).toBe(ESLINT_SUPPRESSIONS);

    const shrunk = shrinkTypescriptBaselines(ports, ROOT, "0.0.0", SETTINGS);

    expect(shrunk.stale).toHaveLength(5);
    expect(shrunk.stale.at(-1)).toEqual({ kind: "architecture", file: "src/old.ts" });
    expect(JSON.parse(fs.readText(`${ROOT}/.numenor-baseline/types.json`))).toEqual({
      files: { "src/a.ts": { TS2322: 2 } },
    });
    expect(fs.readText(`${ROOT}/.prettierignore`)).toContain("src/b.ts");
    expect(fs.readText(`${ROOT}/.prettierignore`)).not.toContain("src/a.ts");
    expect(JSON.parse(fs.readText(`${ROOT}/eslint-suppressions.json`))).toEqual({
      "src/core/bad.ts": { "no-var": { count: 1 } },
    });
    expect(
      (JSON.parse(fs.readText(`${ROOT}/numenor.json`)) as TypescriptSettings).legacyModules,
    ).toEqual([]);
  });

  it("reports a tool that cannot run instead of guessing", () => {
    const fs = memoryFs({ "eslint-suppressions.json": ESLINT_SUPPRESSIONS });
    const { runner } = scripted({ eslint: { exitCode: 2, stdout: "", stderr: "boom" } }, fs);

    const report = findStaleTypescript(portsOf(fs, runner), ROOT, "lint");

    expect(report.error).toContain("boom");

    const { runner: npxCanceled } = scripted(
      { eslint: { exitCode: 1, stdout: "", stderr: "npm error npx canceled\n" } },
      fs,
    );
    const canceled = findStaleTypescript(portsOf(fs, npxCanceled), ROOT, "lint");
    expect(canceled.error).toContain("npm error npx canceled");
  });

  it("removes the temporary suppressions copy even if ESLint throws or writes invalid JSON", () => {
    const eslintStep = {
      name: "eslint",
      tool: "npx",
      args: ["--no-install", "eslint", ".", "--pass-on-unpruned-suppressions"],
    };

    const throwingFs = memoryFs({ "eslint-suppressions.json": ESLINT_SUPPRESSIONS });
    const throwingRunner: ProcessRunner = {
      run() {
        throw new Error("spawn failure");
      },
    };
    expect(() => runEslintStep(portsOf(throwingFs, throwingRunner), ROOT, eslintStep)).toThrow(
      "spawn failure",
    );
    expect(throwingFs.exists(`${ROOT}/eslint-suppressions.pruned.tmp.json`)).toBe(false);
    expect(throwingFs.readText(`${ROOT}/eslint-suppressions.json`)).toBe(ESLINT_SUPPRESSIONS);

    const badJsonFs = memoryFs({ "eslint-suppressions.json": ESLINT_SUPPRESSIONS });
    const { runner: badJsonRunner } = scripted(
      {
        "--prune-suppressions": (f) => {
          f.writeText(`${ROOT}/eslint-suppressions.pruned.tmp.json`, "{not json");
          return { exitCode: 0, stdout: "", stderr: "" };
        },
      },
      badJsonFs,
    );
    const run = runEslintStep(portsOf(badJsonFs, badJsonRunner), ROOT, eslintStep);
    expect(badJsonFs.exists(`${ROOT}/eslint-suppressions.pruned.tmp.json`)).toBe(false);
    expect(badJsonFs.readText(`${ROOT}/eslint-suppressions.json`)).toBe(ESLINT_SUPPRESSIONS);
    expect(run.stale?.error).toContain("eslint-suppressions.pruned.tmp.json is not valid JSON");
    expect(findStaleTypescript(portsOf(badJsonFs, badJsonRunner), ROOT, "lint", run)).toEqual({
      stale: [],
      error: run.stale?.error,
      runs: [],
    });
  });

  it("normalizes eslint-suppressions.json to two-space JSON with a final newline and names it on bad JSON", () => {
    const compact = '{"src/core/bad.ts":{"no-var":{"count":1}}}';
    const expected =
      '{\n  "src/core/bad.ts": {\n    "no-var": {\n      "count": 1\n    }\n  }\n}\n';

    const initFs = memoryFs({});
    const initTools = scripted(
      {
        "--suppress-all": (f) => {
          f.writeText(`${ROOT}/eslint-suppressions.json`, compact);
          return { exitCode: 0, stdout: "", stderr: "" };
        },
      },
      initFs,
    );
    recordTypescriptBaselines(portsOf(initFs, initTools.runner), ROOT);
    expect(initFs.readText(`${ROOT}/eslint-suppressions.json`)).toBe(expected);

    const upgradeFs = memoryFs({});
    const upgradeTools = scripted(
      {
        "--suppress-all": (f) => {
          f.writeText(`${ROOT}/eslint-suppressions.json`, compact);
          return { exitCode: 0, stdout: "", stderr: "" };
        },
      },
      upgradeFs,
    );
    addNewTypescriptViolations(portsOf(upgradeFs, upgradeTools.runner), ROOT);
    expect(upgradeFs.readText(`${ROOT}/eslint-suppressions.json`)).toBe(expected);

    const badFs = memoryFs({});
    const badTools = scripted(
      {
        "--suppress-all": (f) => {
          f.writeText(`${ROOT}/eslint-suppressions.json`, "{not json");
          return { exitCode: 0, stdout: "", stderr: "" };
        },
      },
      badFs,
    );
    expect(() => recordTypescriptBaselines(portsOf(badFs, badTools.runner), ROOT)).toThrow(
      "eslint-suppressions.json is not valid JSON",
    );
    expect(() => addNewTypescriptViolations(portsOf(badFs, badTools.runner), ROOT)).toThrow(
      "eslint-suppressions.json is not valid JSON",
    );
  });

  it("reports could not be measured when a reused tsc run crashes or fails without diagnostics", () => {
    const fs = memoryFs({
      ".numenor-baseline/types.json": JSON.stringify({
        files: { "src/core/bad.ts": { TS2322: 1 } },
      }),
    });
    const ports = portsOf(fs, scripted({}, fs).runner);

    const noDiagnostics = findStaleTypescript(ports, ROOT, "types", {
      exitCode: 1,
      stdout: "",
      stderr: "npm error could not determine executable to run\n",
    });
    expect(noDiagnostics.stale).toEqual([]);
    expect(noDiagnostics.runs).toEqual([]);
    expect(noDiagnostics.error).toContain("without reporting TypeScript errors");
    expect(noDiagnostics.error).toContain("could not determine executable to run");

    const crashed = findStaleTypescript(ports, ROOT, "types", {
      exitCode: 134,
      stdout: "",
      stderr: "FATAL ERROR: Reached heap limit\n",
    });
    expect(crashed.stale).toEqual([]);
    expect(crashed.runs).toEqual([]);
    expect(crashed.error).toContain("did not complete");
    expect(crashed.error).toContain("Reached heap limit");

    const fixed = findStaleTypescript(ports, ROOT, "types", {
      exitCode: 0,
      stdout: "",
      stderr: "",
    });
    expect(fixed.error).toBeUndefined();
    expect(fixed.runs).toEqual([]);
    expect(fixed.stale).toEqual([{ kind: "types", file: "src/core/bad.ts", rule: "TS2322" }]);

    const emptyPorts = portsOf(memoryFs({}), scripted({}, fs).runner);
    const emptyBaseline = findStaleTypescript(emptyPorts, ROOT, "types", {
      exitCode: null,
      stdout: "",
      stderr: "",
    });
    expect(emptyBaseline).toEqual({ stale: [], runs: [] });
  });

  it("reports per-file debt and totals", () => {
    const fs = memoryFs({
      ".prettierignore":
        "# >>> numenor baseline (managed by numenor: `numenor baseline --shrink`)\nsrc/a.ts\n# <<< numenor baseline\n",
      ".numenor-baseline/types.json": JSON.stringify({ files: { "src/a.ts": { TS2322: 2 } } }),
      "eslint-suppressions.json": ESLINT_SUPPRESSIONS,
    });

    const report = debtReport(portsOf(fs, scripted({}, fs).runner), ROOT, SETTINGS);

    expect(report).toContain("src/a.ts (3)");
    expect(report).toContain("  format: not yet formatted");
    expect(report).toContain("  types: TS2322 (2)");
    expect(report).toContain("src/core/bad.ts (2)");
    expect(report).toContain("  lint: @typescript-eslint/no-unused-vars, no-var");
    expect(report).toContain("src/old.ts (1)");
    expect(report).toMatch(/lint: 2\n {2}types: 2\n {2}architecture: 1\n {2}overall: 6/);
  });
});

describe("type baseline when tsc stops before it checks types", () => {
  const BASELINE_FILES = {
    ".prettierignore":
      "# >>> numenor baseline (managed by numenor: `numenor baseline --shrink`)\nsrc/a.ts\n# <<< numenor baseline\n",
    ".numenor-baseline/types.json": JSON.stringify({
      files: { "src/core/bad.ts": { TS2322: 1 }, "src/core/fixed.ts": { TS2345: 1 } },
    }),
    "eslint-suppressions.json": ESLINT_SUPPRESSIONS,
  };

  /** A project where every lint and format entry is stale, and `tsc` answers `tsc`. */
  function project(
    tsc: RunResult,
    files: Record<string, string> = BASELINE_FILES,
    parsed: RunResult = { exitCode: 0, stdout: "", stderr: "" },
  ) {
    const fs = memoryFs(files);
    const { runner } = scripted(
      {
        "--prune-suppressions": (f) => {
          f.writeText(`${ROOT}/eslint-suppressions.pruned.tmp.json`, "{}");
          return { exitCode: 0, stdout: "", stderr: "" };
        },
        "--noCheck": parsed,
        "tsc --noEmit": tsc,
      },
      fs,
    );
    return { fs, ports: portsOf(fs, runner) };
  }

  it.each(["missingKitConfig", "missingProjectConfig", "noInputs", "removedOption"] as const)(
    "does not call entries stale, and shrinks nothing: %s",
    (name) => {
      const tsc = CONFIG_ERRORS[name];
      const { fs, ports } = project(tsc);
      const before = new Map(fs.files);

      for (const reused of [tsc, undefined]) {
        const report = findStaleTypescript(ports, ROOT, "types", reused);
        expect(report.stale).toEqual([]);
        expect(report.error).toContain("only configuration errors");
        expect(report.error).toContain(tsc.stdout.trim());
      }

      const shrunk = shrinkTypescriptBaselines(ports, ROOT, "0.0.0", SETTINGS);
      expect(shrunk.stale).toEqual([]);
      expect(shrunk.error).toContain(tsc.stdout.trim());
      expect(fs.files).toEqual(before);
    },
  );

  it("still measures and shrinks when tsc reports source errors beside the configuration error", () => {
    const { fs, ports } = project(CONFIG_ERRORS.unknownOption);
    const stale = [{ kind: "types", file: "src/core/fixed.ts", rule: "TS2345" }];

    expect(findStaleTypescript(ports, ROOT, "types")).toMatchObject({ stale });
    const shrunk = shrinkTypescriptBaselines(ports, ROOT, "0.0.0", SETTINGS);

    expect(shrunk.error).toBeUndefined();
    expect(shrunk.stale).toEqual(expect.arrayContaining(stale));
    expect(JSON.parse(fs.readText(`${ROOT}/.numenor-baseline/types.json`))).toEqual({
      files: { "src/core/bad.ts": { TS2322: 1 } },
    });
  });

  it("removes the whole type baseline once tsc passes", () => {
    const { fs, ports } = project({ exitCode: 0, stdout: "", stderr: "" });

    expect(shrinkTypescriptBaselines(ports, ROOT, "0.0.0", SETTINGS).error).toBeUndefined();
    expect(fs.exists(`${ROOT}/.numenor-baseline/types.json`)).toBe(false);
  });

  it("accepts a recorded configuration error that hides no other entry", () => {
    const { ports } = project(CONFIG_ERRORS.removedOption, {
      ".numenor-baseline/types.json": JSON.stringify({
        files: { ".numenor/tsconfig.json": { TS5102: 1 } },
      }),
    });

    expect(findStaleTypescript(ports, ROOT, "types")).toMatchObject({ stale: [] });
    expect(findStaleTypescript(ports, ROOT, "types").error).toBeUndefined();
    expect(addNewTypescriptViolations(ports, ROOT)).toEqual([]);
  });

  it("shrinks nothing when tsc could not be started by npx", () => {
    const { fs, ports } = project({ exitCode: 1, stdout: "", stderr: "npm error canceled\n" });
    const before = new Map(fs.files);

    const shrunk = shrinkTypescriptBaselines(ports, ROOT, "0.0.0", SETTINGS);

    expect(shrunk.error).toContain("npm error canceled");
    expect(fs.files).toEqual(before);
  });

  it("does not record a configuration error that hides the source errors", () => {
    const init = project(CONFIG_ERRORS.removedOption, {});
    expect(() => recordTypescriptBaselines(init.ports, ROOT)).toThrow("only configuration errors");
    expect(init.fs.exists(`${ROOT}/.numenor-baseline/types.json`)).toBe(false);

    const upgrade = project(CONFIG_ERRORS.removedOption);
    const before = new Map(upgrade.fs.files);
    expect(() => addNewTypescriptViolations(upgrade.ports, ROOT)).toThrow(
      "only configuration errors",
    );
    expect(upgrade.fs.files).toEqual(before);
  });

  it.each(["syntax", "jsx"] as const)(
    "changes no baseline while a syntax error hides the type errors: %s",
    (name) => {
      const { measured, parsed } = SYNTAX_ERRORS[name];
      const { fs, ports } = project(measured, BASELINE_FILES, parsed);
      const before = new Map(fs.files);

      const report = findStaleTypescript(ports, ROOT, "types", measured);
      expect(report.stale).toEqual([]);
      expect(report.error).toContain("syntax errors");
      expect(report.error).toContain(parsed.stdout.trim());
      expect(report.runs?.map((run) => run.command)).toEqual([
        expect.stringContaining("--noCheck"),
      ]);

      const shrunk = shrinkTypescriptBaselines(ports, ROOT, "0.0.0", SETTINGS);
      expect(shrunk.error).toContain(parsed.stdout.trim());
      expect(() => addNewTypescriptViolations(ports, ROOT)).toThrow("syntax errors");
      expect(fs.files).toEqual(before);

      const init = project(measured, {}, parsed);
      expect(() => recordTypescriptBaselines(init.ports, ROOT)).toThrow("syntax errors");
      expect(init.fs.exists(`${ROOT}/.numenor-baseline/types.json`)).toBe(false);
    },
  );

  it("changes no baseline when the parse-only run of tsc crashes", () => {
    const crashed = { exitCode: 1, stdout: "", stderr: "out of memory\n" };
    const { fs, ports } = project(SYNTAX_ERRORS.syntax.measured, BASELINE_FILES, crashed);
    const before = new Map(fs.files);

    expect(shrinkTypescriptBaselines(ports, ROOT, "0.0.0", SETTINGS).error).toContain(
      "could not be measured",
    );
    expect(fs.files).toEqual(before);
  });

  it("still shrinks when a type error with a TS1xxx code remains", () => {
    const { measured, parsed } = SYNTAX_ERRORS.typeOnlyImport;
    const { fs, ports } = project(measured, BASELINE_FILES, parsed);

    expect(findStaleTypescript(ports, ROOT, "types").stale).toHaveLength(2);
    expect(shrinkTypescriptBaselines(ports, ROOT, "0.0.0", SETTINGS).error).toBeUndefined();
    expect(fs.exists(`${ROOT}/.numenor-baseline/types.json`)).toBe(false);
  });

  it("lets a project without source files adopt the kit", () => {
    const { ports } = project(CONFIG_ERRORS.noInputs, {});

    expect(recordTypescriptBaselines(ports, ROOT).types).toBe(1);
  });
});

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

/**
 * Replays the tools' real output formats. A source file declares its violations in comments:
 * `// @lint no-var`, `// @type TS2322` and `// @ugly`; the replay finds them the way the tools
 * would find the real violations.
 */
function tools(): ProcessRunner {
  const sources = (cwd: string): string[] =>
    sh(cwd, "git", "ls-files", "-co", "--exclude-standard", "src")
      .trim()
      .split("\n")
      .filter(Boolean);
  const markers = (cwd: string, tag: string): [string, string][] =>
    sources(cwd).flatMap((file) =>
      [
        ...readFileSync(join(cwd, file), "utf8").matchAll(new RegExp(`@${tag}(?: (\\S+))?`, "g")),
      ].map((match): [string, string] => [file, match[1] ?? ""]),
    );
  const counts = (pairs: [string, string][]): Record<string, Record<string, { count: number }>> => {
    const result: Record<string, Record<string, { count: number }>> = {};
    for (const [file, rule] of pairs) {
      const rules = (result[file] ??= {});
      rules[rule] = { count: (rules[rule]?.count ?? 0) + 1 };
    }
    return result;
  };
  const read = (path: string): Record<string, Record<string, { count: number }>> =>
    existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Counts) : {};
  const ok: RunResult = { exitCode: 0, stdout: "", stderr: "" };

  return {
    run(command, args, cwd) {
      const line = args.join(" ");
      if (command === "npm") return ok;
      if (line.includes("eslint") && line.includes("--suppress-all")) {
        const found = counts(markers(cwd, "lint"));
        writeFileSync(join(cwd, "eslint-suppressions.json"), JSON.stringify(found, null, 2));
        return ok;
      }
      if (line.includes("eslint") && line.includes("--prune-suppressions")) {
        const location = join(cwd, args[args.indexOf("--suppressions-location") + 1] ?? "");
        const found = counts(markers(cwd, "lint"));
        const recorded = read(location);
        const kept: Record<string, Record<string, { count: number }>> = {};
        for (const [file, rules] of Object.entries(recorded)) {
          for (const [rule, { count }] of Object.entries(rules)) {
            const n = Math.min(count, found[file]?.[rule]?.count ?? 0);
            if (n > 0) (kept[file] ??= {})[rule] = { count: n };
          }
        }
        writeFileSync(location, JSON.stringify(kept, null, 2));
        const over = Object.entries(found).flatMap(([file, rules]) =>
          Object.entries(rules)
            .filter(([rule, { count }]) => count > (recorded[file]?.[rule]?.count ?? 0))
            .map(([rule]) => `  1:1  error  Unexpected  ${rule}  (${file})`),
        );
        return over.length > 0 ? { exitCode: 1, stdout: `${over.join("\n")}\n`, stderr: "" } : ok;
      }
      if (line.includes("eslint")) {
        const found = counts(markers(cwd, "lint"));
        const recorded = read(join(cwd, "eslint-suppressions.json"));
        const over = Object.entries(found).flatMap(([file, rules]) =>
          Object.entries(rules)
            .filter(([rule, { count }]) => count > (recorded[file]?.[rule]?.count ?? 0))
            .map(([rule]) => `  1:1  error  Unexpected  ${rule}  (${file})`),
        );
        return over.length > 0 ? { exitCode: 1, stdout: `${over.join("\n")}\n`, stderr: "" } : ok;
      }
      if (line.includes("prettier")) {
        const ignoreFile = line.includes("--list-different")
          ? (args[args.lastIndexOf("--ignore-path") + 1] ?? "")
          : ".prettierignore";
        const ignored = existsSync(join(cwd, ignoreFile))
          ? readFileSync(join(cwd, ignoreFile), "utf8").split("\n")
          : [];
        const ugly = markers(cwd, "ugly")
          .map(([file]) => file)
          .filter((f) => !ignored.includes(f));
        if (ugly.length === 0) return ok;
        const list = line.includes("--list-different");
        return list
          ? { exitCode: 1, stdout: `${ugly.join("\n")}\n`, stderr: "" }
          : {
              exitCode: 1,
              stdout: "Checking formatting...\n",
              stderr: ugly.map((f) => `[warn] ${f}\n`).join(""),
            };
      }
      if (line.includes("--noCheck")) return ok;
      if (line.includes("tsc")) {
        const found = markers(cwd, "type").map(
          ([file, code]) =>
            `${file}(1,14): error ${code}: Type 'string' is not assignable to type 'number'.\n`,
        );
        return found.length > 0 ? { exitCode: 2, stdout: found.join(""), stderr: "" } : ok;
      }
      return ok;
    },
  };
}

const MANIFEST = `${JSON.stringify({ name: "myapp", private: true, scripts: { test: "vitest run" }, devDependencies: { typescript: "^6.0.3" } }, null, 2)}\n`;

/** A project with a lint, a format and a type violation, and a file outside the layers. */
function violating(): string {
  const dir = mkdtempSync(join(tmpdir(), "numenor-ts-baseline-"));
  temps.push(dir);
  sh(dir, "git", "init", "-q", "-b", "main");
  sh(dir, "git", "config", "user.email", "t@example.com");
  sh(dir, "git", "config", "user.name", "t");
  write(dir, {
    ".gitignore": "node_modules/\n",
    "package.json": MANIFEST,
    "node_modules/typescript/package.json": JSON.stringify({ version: "6.0.3" }),
    "src/index.ts": "export const answer = 42;\n// @lint no-var\n",
    "src/core/ugly.ts": "export   const a = 1;\n// @ugly\n",
    "src/core/bad.ts": 'export const b: number = "x";\n// @type TS2322\n// @type TS2322\n',
  });
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", "start");
  return dir;
}

function run(dir: string, ...args: string[]) {
  return main(args, { version: "0.0.0", cwd: dir, ports: { runner: tools() } });
}

function commit(dir: string, message: string): void {
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", message);
}

function sourceFiles(dir: string): Record<string, string> {
  return Object.fromEntries(
    ["src/index.ts", "src/core/ugly.ts", "src/core/bad.ts"].map((file) => [
      file,
      readFileSync(join(dir, file), "utf8"),
    ]),
  );
}

describe("TypeScript baselines (commands end to end)", { timeout: 30_000 }, () => {
  function adopt(): string {
    const dir = violating();
    const before = sourceFiles(dir);
    const init = run(dir, "init", "--typescript", "--pattern", "hexagonal");
    expect(init.exitCode).toBe(0);
    expect(init.stdout).toContain(
      "Baselines: 1 lint violations, 1 unformatted files, 2 type errors.",
    );
    expect(init.stdout).toContain("The check passed");
    expect(sourceFiles(dir)).toEqual(before);
    commit(dir, "adopt");
    return dir;
  }

  it("init records the baselines and the check passes without changing a source file", () => {
    const dir = adopt();

    expect(run(dir, "check").exitCode).toBe(0);
    expect(readFileSync(join(dir, "eslint-suppressions.json"), "utf8")).toMatch(/\n$/);
    expect(readFileSync(join(dir, ".prettierignore"), "utf8")).toContain("src/core/ugly.ts");
    expect(JSON.parse(readFileSync(join(dir, ".numenor-baseline/types.json"), "utf8"))).toEqual({
      files: { "src/core/bad.ts": { TS2322: 2 } },
    });
    expect(
      (JSON.parse(readFileSync(join(dir, "numenor.json"), "utf8")) as TypescriptSettings)
        .legacyModules,
    ).toEqual(["src/index.ts"]);
  });

  it("fails with stale entries once a baselined violation is fixed, and shrink fixes the check", () => {
    const dir = adopt();
    write(dir, {
      "src/index.ts": "export const answer = 42;\n",
      "src/core/ugly.ts": "export const a = 1;\n",
      "src/core/bad.ts": 'export const b: number = "x";\n// @type TS2322\n',
    });

    const failed = run(dir, "check");

    expect(failed.exitCode).toBe(1);
    expect(failed.stdout).toContain("lint baseline has no stale entries: FAILED");
    expect(failed.stdout).toContain("lint baseline: src/index.ts no-var");
    expect(failed.stdout).toContain("format baseline: src/core/ugly.ts (already formatted)");
    expect(failed.stdout).toContain("type baseline: src/core/bad.ts TS2322");
    expect(failed.stdout).toContain("numenor baseline --shrink");

    const shrink = run(dir, "baseline", "--shrink");
    expect(shrink.exitCode).toBe(0);
    expect(shrink.stdout).toContain("Removed 3 stale baseline entries");

    const after = run(dir, "check");
    expect(after.stdout).toContain("All 10 steps passed, 1 skipped.");
    expect(readFileSync(join(dir, ".prettierignore"), "utf8")).not.toContain("ugly");
  });

  it("fails a new violation in a baselined file", () => {
    const dir = adopt();
    write(dir, {
      "src/core/bad.ts":
        'export const b: number = "x";\n// @type TS2322\n// @type TS2322\n// @type TS2322\n',
      "src/core/ugly.ts": "export   const a = 1;\n// @ugly\n// @lint no-var\n",
    });

    const result = run(dir, "check");

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("tsc --noEmit: errors the type baseline does not cover:");
    expect(result.stdout).toContain(
      "src/core/bad.ts(1,14): error TS2322: Type 'string' is not assignable to type 'number'.",
    );
    expect(result.stdout).toMatch(/FAILED {3}tsc --noEmit/);
    expect(result.stdout).toMatch(/FAILED {3}eslint/);
    expect(result.stdout).not.toMatch(/FAILED {3}prettier/);
  });

  it("reports the TypeScript debt per file with totals", () => {
    const dir = adopt();

    const report = run(dir, "baseline", "--report");

    expect(report.exitCode).toBe(0);
    expect(report.stdout).toContain("src/core/bad.ts (2)");
    expect(report.stdout).toContain("  types: TS2322 (2)");
    expect(report.stdout).toContain("src/core/ugly.ts (1)");
    expect(report.stdout).toContain("src/index.ts (2)");
    expect(report.stdout).toContain("  lint: no-var");
    expect(report.stdout).toContain("overall: 5");
  });
});
