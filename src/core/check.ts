import { join } from "node:path";
import { generateNumenorDir } from "./kit-files.ts";
import { generateTypescriptNumenorDir } from "./typescript-kit-files.ts";
import { ancestorGitignores } from "./typescript-baselines.ts";
import { evaluateLooseningGuard } from "./loosening.ts";
import {
  checkModulePlacement,
  checkTypescriptPlacement,
  parseImportLinterOutput,
} from "./module-placement.ts";
import type { Ports, RunResult } from "./ports.ts";
import { describeStale, findStale, type StaleEntry } from "./ratchet.ts";
import type { Settings, TypescriptSettings } from "./settings.ts";
import { isRecord } from "./toml-parse.ts";
import { findProject } from "./project-folder.ts";
import {
  findStaleTypescript,
  parseTscOutput,
  readTypescriptTypeBaseline,
  uncoveredErrors,
  type UncoveredError,
} from "./typescript-baselines.ts";

export interface CheckResult {
  readonly exitCode: 0 | 1;
  readonly stdout: string;
  readonly stderr: string;
}

interface Step {
  readonly name: string;
  readonly tool: string;
  readonly args: readonly string[];
  /** Exit codes that count as passed; only 0 when absent. */
  readonly passCodes?: readonly number[];
}

/** pytest's exit code when it finds no tests: a project may not have any yet. */
const NO_TESTS_COLLECTED = 5;

const UV_PREFIX = ["run", "--group", "numenor"];

function step(name: string, ...args: string[]): Step {
  return { name, tool: "uv", args: [...UV_PREFIX, name, ...args] };
}

/** The tool steps of the check, in the order they run. */
export const PYTHON_STEPS: readonly Step[] = [
  { ...step("ruff", "format", "--check"), name: "ruff format --check" },
  { ...step("ruff", "check"), name: "ruff check" },
  step("basedpyright"),
  step("lint-imports", "--config", ".numenor/importlinter.toml"),
  {
    // `python -m` puts the project root on the import path, which importlib mode does not.
    name: "pytest",
    tool: "uv",
    args: [
      ...UV_PREFIX,
      ...["python", "-m", "pytest", "-o", "strict=true", "--import-mode=importlib"],
      ...["-ra", "--cov", "--cov-branch"],
    ],
    passCodes: [0, NO_TESTS_COLLECTED],
  },
];

const NPX = ["--no-install"];

/** The tool steps of the check for a TypeScript project, in the order they run. */
/**
 * The TypeScript steps for the project at `root`. Naming any ignore file stops Prettier reading
 * its defaults, so the project's own `.gitignore` and `.prettierignore` are named too.
 */
function typescriptSteps(ports: Ports, root: string): readonly Step[] {
  const ancestors = ancestorGitignores(ports, root);
  if (ancestors.length === 0) return TYPESCRIPT_STEPS;
  const ignores = ["--ignore-path", ".gitignore", "--ignore-path", ".prettierignore", ...ancestors];
  return TYPESCRIPT_STEPS.map((item) =>
    item.name === "prettier --check" ? { ...item, args: [...item.args, ...ignores] } : item,
  );
}

export const TYPESCRIPT_STEPS: readonly Step[] = [
  { name: "prettier --check", tool: "npx", args: [...NPX, "prettier", "--check", "."] },
  {
    // Stale suppressions are reported by their own step, not by the lint step.
    name: "eslint",
    tool: "npx",
    args: [...NPX, "eslint", ".", "--pass-on-unpruned-suppressions"],
  },
  {
    name: "tsc --noEmit",
    tool: "npx",
    args: [...NPX, "tsc", "--noEmit", "--pretty", "false", "-p", ".numenor/tsconfig.json"],
  },
  { name: "depcruise", tool: "npx", args: [...NPX, "depcruise", "src"] },
  { name: "npm test", tool: "npm", args: ["test"] },
];

const BASELINE_STEPS = [
  { kind: "lint", name: "lint baseline has no stale entries" },
  { kind: "format", name: "format baseline has no stale entries" },
  { kind: "types", name: "type baseline has no stale entries" },
] as const;

const TSC_NAME = "tsc --noEmit";

function describeUncovered(errors: readonly UncoveredError[]): string[] {
  return [
    "tsc --noEmit: errors the type baseline does not cover:",
    ...errors.map(
      (error) =>
        `  ${error.file === "" ? "(no file)" : error.file} ${error.code} (${String(error.extra)} more than the baseline records)`,
    ),
  ];
}

function staleEntries(
  ports: Ports,
  root: string,
  settings: Settings | TypescriptSettings,
  tscRun: RunResult | undefined,
): { readonly stale: readonly StaleEntry[]; readonly error?: string } {
  if (settings.language !== "typescript") return findStale(ports, root);
  const report = findStaleTypescript(ports, root, tscRun);
  const stale = [...report.lint, ...report.format, ...report.types];
  return report.error === undefined ? { stale } : { stale, error: report.error };
}

const INTEGRITY_NAME = ".numenor/ is up to date";
const MODULE_PLACEMENT_NAME = "module placement";
const LOOSENING_GUARD_NAME = "loosening guard";

function stepFailureDetail(item: Step, run: RunResult): string {
  if (run.exitCode === null) return "could not be started";
  const base = `exit code ${String(run.exitCode)}`;
  if (item.name !== "lint-imports") return base;
  const parsed = parseImportLinterOutput(run.stdout);
  if (parsed.brokenContracts.length > 0) {
    return `${base}: broken — ${parsed.brokenContracts.map((c) => c.name).join("; ")}`;
  }
  if (parsed.error !== undefined) return `${base}: ${parsed.error}`;
  return base;
}

export function commandLine(item: Step): string {
  return [item.tool, ...item.args].join(" ");
}

/** The settings of a Python or TypeScript project, or the reason they cannot be used. */
export function readProjectSettings(
  ports: Ports,
  root: string,
): Settings | TypescriptSettings | string {
  const path = join(root, "numenor.json");
  if (!ports.fs.exists(path)) {
    return "numenor.json not found: this project has not adopted the kit (run `numenor init`)";
  }
  try {
    const parsed: unknown = JSON.parse(ports.fs.readText(path));
    const common =
      isRecord(parsed) &&
      typeof parsed.baseBranch === "string" &&
      parsed.baseBranch.trim() !== "" &&
      Array.isArray(parsed.legacyModules);
    if (common && parsed.language === "typescript") return parsed as unknown as TypescriptSettings;
    if (!common || typeof parsed.package !== "string") {
      return "numenor.json is missing `package`, `baseBranch` or `legacyModules`";
    }
    return parsed as unknown as Settings;
  } catch {
    return "numenor.json is not valid JSON";
  }
}

/** The settings of a Python project; the commands that only know Python refuse a TypeScript one. */
export function readSettings(ports: Ports, root: string): Settings | string {
  const settings = readProjectSettings(ports, root);
  if (typeof settings !== "string" && settings.language === "typescript") {
    return "this is a TypeScript project, and this command is not available for TypeScript yet";
  }
  return settings;
}

/** The files of `.numenor/` that differ from what the installed kit generates. */
function differingFiles(
  ports: Ports,
  root: string,
  kitVersion: string,
  settings: Settings | TypescriptSettings,
): string[] {
  const expected =
    settings.language === "typescript"
      ? generateTypescriptNumenorDir(kitVersion, ports.typescriptKit(), settings)
      : generateNumenorDir(kitVersion, ports.pythonKit(), settings);
  return Object.entries(expected)
    .filter(([path, text]) => {
      const file = join(root, path);
      return !ports.fs.exists(file) || ports.fs.readText(file) !== text;
    })
    .map(([path]) => path);
}

function hasTestScript(ports: Ports, root: string): boolean {
  try {
    const manifest: unknown = JSON.parse(ports.fs.readText(join(root, "package.json")));
    return isRecord(manifest) && isRecord(manifest.scripts) && "test" in manifest.scripts;
  } catch {
    return true;
  }
}

export interface StepResult {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

/** Runs every step of the check in the project at `root`. */
export function runCheckSteps(
  root: string,
  kitVersion: string,
  settings: Settings | TypescriptSettings,
  ports: Ports,
): { readonly out: string[]; readonly results: StepResult[] } {
  const out: string[] = [];
  const results: StepResult[] = [];

  const differing = differingFiles(ports, root, kitVersion, settings);
  if (differing.length > 0) {
    out.push(
      `${INTEGRITY_NAME}: FAILED. These files differ from what Númenor ${kitVersion} generates:`,
      ...differing.map((file) => `  ${file}`),
      "Do not edit them; run `numenor upgrade` to rewrite them.",
      "",
    );
  }
  results.push({
    name: INTEGRITY_NAME,
    ok: differing.length === 0,
    detail: differing.join(", "),
  });

  let tscRun: RunResult | undefined;
  const steps = settings.language === "typescript" ? typescriptSteps(ports, root) : PYTHON_STEPS;
  for (const item of steps) {
    const command = commandLine(item);
    out.push(`$ ${command}`);
    if (item.name === "npm test" && !hasTestScript(ports, root)) {
      out.push("npm test: passed (package.json has no `test` script)", "");
      results.push({ name: item.name, ok: true, detail: "no test script" });
      continue;
    }
    const run = ports.runner.run(item.tool, item.args, root);
    out.push(...[run.stdout, run.stderr].filter((text) => text !== ""));
    let ok = run.exitCode !== null && (item.passCodes ?? [0]).includes(run.exitCode);
    if (item.name === TSC_NAME) {
      tscRun = run;
      if (!ok && run.exitCode !== null) {
        const uncovered = uncoveredErrors(
          readTypescriptTypeBaseline(ports, root),
          parseTscOutput(run.stdout),
        );
        ok = uncovered.length === 0 && Object.keys(parseTscOutput(run.stdout)).length > 0;
        if (!ok && uncovered.length > 0) out.push(...describeUncovered(uncovered));
        if (ok) out.push(`${item.name}: passed (every error is in the type baseline)`);
      }
    }
    if (ok && run.exitCode !== 0)
      out.push(`${item.name}: passed (exit code ${String(run.exitCode)})`);
    const detail = ok ? `exit code ${String(run.exitCode)}` : stepFailureDetail(item, run);
    if (!ok) out.push(`${item.name}: FAILED (${detail})`);
    out.push("");
    results.push({ name: item.name, ok, detail });
  }

  const baselines = staleEntries(ports, root, settings, tscRun);
  const unknown = baselines.error !== undefined;
  if (unknown) out.push(`baselines could not be measured: ${baselines.error ?? ""}`, "");
  for (const kind of BASELINE_STEPS) {
    const stale = baselines.stale.filter((entry) => entry.kind === kind.kind);
    if (stale.length > 0) {
      out.push(
        `${kind.name}: FAILED. These entries no longer match a violation:`,
        ...stale.map((entry) => `  ${describeStale(entry)}`),
        "Run `numenor baseline --shrink` to remove them.",
        "",
      );
    }
    results.push({
      name: kind.name,
      ok: !unknown && stale.length === 0,
      detail: unknown ? "could not be measured" : `${String(stale.length)} stale`,
    });
  }

  const placement =
    settings.language === "typescript"
      ? checkTypescriptPlacement(ports.fs, root, settings.legacyModules)
      : checkModulePlacement(ports.fs, root, settings);
  const layersDir = settings.language === "typescript" ? "src" : settings.package;
  if (placement.unlisted.length > 0) {
    out.push(
      `${MODULE_PLACEMENT_NAME}: FAILED. New ${settings.language === "typescript" ? "files" : "modules"} outside ${layersDir}/{core,adapters,entrypoints}:`,
      ...placement.unlisted.map((mod) => `  ${mod}`),
      "Move new code into core, adapters or entrypoints.",
      "",
    );
  }
  if (placement.stale.length > 0) {
    out.push(
      `${MODULE_PLACEMENT_NAME}: FAILED. These legacy modules no longer exist:`,
      ...placement.stale.map((mod) => `  ${describeStale({ kind: "architecture", file: mod })}`),
      "Run `numenor baseline --shrink` to remove them.",
      "",
    );
  }
  const placementDetail = [
    placement.unlisted.length > 0
      ? `${String(placement.unlisted.length)} outside layers`
      : undefined,
    placement.stale.length > 0 ? `${String(placement.stale.length)} stale` : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(", ");
  results.push({
    name: MODULE_PLACEMENT_NAME,
    ok: placement.unlisted.length === 0 && placement.stale.length === 0,
    detail: placementDetail,
  });

  const loosening = evaluateLooseningGuard(ports, root, settings);
  if (loosening.status === "skipped") {
    out.push(`${LOOSENING_GUARD_NAME}: skipped (${loosening.note}).`, "");
    results.push({ name: LOOSENING_GUARD_NAME, ok: true, detail: "skipped" });
  } else if (loosening.status === "error") {
    out.push(`${LOOSENING_GUARD_NAME}: FAILED. ${loosening.message}`, "");
    results.push({ name: LOOSENING_GUARD_NAME, ok: false, detail: loosening.summary });
  } else if (loosening.status === "failed") {
    out.push(
      `${LOOSENING_GUARD_NAME}: FAILED. Standards were loosened compared with base branch "${loosening.baseBranch}":`,
      ...loosening.loosenings.map((item) => `  ${item}`),
      'Undo the loosening (only a human approves deliberate loosenings with `numenor approve-loosening --reason "<why>"`).',
      "",
    );
    results.push({
      name: LOOSENING_GUARD_NAME,
      ok: false,
      detail: `${String(loosening.loosenings.length)} unapproved`,
    });
  } else {
    if (loosening.approvedBy !== undefined) {
      out.push(
        `${LOOSENING_GUARD_NAME}: ${String(loosening.count)} loosening(s) approved in ${loosening.approvedBy}.`,
        "",
      );
    }
    results.push({ name: LOOSENING_GUARD_NAME, ok: true, detail: "" });
  }

  return { out, results };
}

export function check(cwd: string, kitVersion: string, ports: Ports): CheckResult {
  const root = findProject(ports, cwd)?.folder;
  if (root === undefined) {
    return { exitCode: 1, stdout: "", stderr: "numenor check: not inside a git repository\n" };
  }
  const settings = readProjectSettings(ports, root);
  if (typeof settings === "string") {
    return { exitCode: 1, stdout: "", stderr: `numenor check: ${settings}\n` };
  }
  const { out, results } = runCheckSteps(root, kitVersion, settings, ports);
  const failed = results.filter((result) => !result.ok);
  out.push("Summary:");
  for (const result of results) {
    const mark = result.ok ? "passed" : "FAILED";
    out.push(`  ${mark}  ${result.name}${result.ok ? "" : ` (${result.detail})`}`);
  }
  out.push(
    failed.length === 0
      ? `All ${String(results.length)} steps passed.`
      : `${String(failed.length)} of ${String(results.length)} steps failed.`,
    "",
  );
  return { exitCode: failed.length === 0 ? 0 : 1, stdout: out.join("\n"), stderr: "" };
}
