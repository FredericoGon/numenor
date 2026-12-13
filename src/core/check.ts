import { join } from "node:path";
import { generateNumenorDir } from "./kit-files.ts";
import { evaluateLooseningGuard } from "./loosening.ts";
import { checkModulePlacement, parseImportLinterOutput } from "./module-placement.ts";
import type { Ports, RunResult } from "./ports.ts";
import { describeStale, findStale } from "./ratchet.ts";
import type { Settings } from "./settings.ts";
import { isRecord } from "./toml-parse.ts";
import { findProject } from "./project-folder.ts";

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

const BASELINE_STEPS = [
  { kind: "lint", name: "lint baseline has no stale entries" },
  { kind: "format", name: "format baseline has no stale entries" },
  { kind: "types", name: "type baseline has no stale entries" },
] as const;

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

export function readSettings(ports: Ports, root: string): Settings | string {
  const path = join(root, "numenor.json");
  if (!ports.fs.exists(path)) {
    return "numenor.json not found: this project has not adopted the kit (run `numenor init`)";
  }
  try {
    const parsed: unknown = JSON.parse(ports.fs.readText(path));
    if (isRecord(parsed) && parsed.language === "typescript") {
      return "this is a TypeScript project, and the check for TypeScript is not available yet";
    }
    if (
      !isRecord(parsed) ||
      typeof parsed.package !== "string" ||
      typeof parsed.baseBranch !== "string" ||
      parsed.baseBranch.trim() === "" ||
      !Array.isArray(parsed.legacyModules)
    ) {
      return "numenor.json is missing `package`, `baseBranch` or `legacyModules`";
    }
    return parsed as unknown as Settings;
  } catch {
    return "numenor.json is not valid JSON";
  }
}

/** The files of `.numenor/` that differ from what the installed kit generates. */
function differingFiles(
  ports: Ports,
  root: string,
  kitVersion: string,
  settings: Settings,
): string[] {
  const expected = generateNumenorDir(kitVersion, ports.pythonKit(), settings);
  return Object.entries(expected)
    .filter(([path, text]) => {
      const file = join(root, path);
      return !ports.fs.exists(file) || ports.fs.readText(file) !== text;
    })
    .map(([path]) => path);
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
  settings: Settings,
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

  for (const item of PYTHON_STEPS) {
    const command = commandLine(item);
    out.push(`$ ${command}`);
    const run = ports.runner.run(item.tool, item.args, root);
    out.push(...[run.stdout, run.stderr].filter((text) => text !== ""));
    const ok = run.exitCode !== null && (item.passCodes ?? [0]).includes(run.exitCode);
    if (ok && run.exitCode !== 0)
      out.push(`${item.name}: passed (exit code ${String(run.exitCode)})`);
    const detail = ok ? `exit code ${String(run.exitCode)}` : stepFailureDetail(item, run);
    if (!ok) out.push(`${item.name}: FAILED (${detail})`);
    out.push("");
    results.push({ name: item.name, ok, detail });
  }

  const baselines = findStale(ports, root);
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

  const placement = checkModulePlacement(ports.fs, root, settings);
  if (placement.unlisted.length > 0) {
    out.push(
      `${MODULE_PLACEMENT_NAME}: FAILED. New modules outside ${settings.package}/{core,adapters,entrypoints}:`,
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
  const settings = readSettings(ports, root);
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
