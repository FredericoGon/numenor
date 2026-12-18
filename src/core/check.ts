import { join } from "node:path";
import { evaluateLooseningGuard } from "./loosening.ts";
import {
  findLanguage,
  languageOf,
  type Language,
  type Step,
  type StepResult,
  type StepRun,
} from "./languages/language.ts";
export type { StepResult } from "./languages/language.ts";
import type { Ports } from "./ports.ts";
import { hasCommonSettings, INCOMPLETE_SETTINGS, type LanguageSettings } from "./settings.ts";
import { describeStale } from "./stale-entry.ts";
import { findProject } from "./project-folder.ts";

export interface CheckResult {
  readonly exitCode: 0 | 1;
  readonly stdout: string;
  readonly stderr: string;
}

const BASELINE_STEPS = [
  { kind: "lint", name: "lint baseline has no stale entries" },
  { kind: "format", name: "format baseline has no stale entries" },
  { kind: "types", name: "type baseline has no stale entries" },
] as const;

const INTEGRITY_NAME = ".numenor/ is up to date";
const MODULE_PLACEMENT_NAME = "module placement";
const LOOSENING_GUARD_NAME = "loosening guard";

function stepFailureDetail(
  language: Language,
  item: Step,
  run: StepRun,
  ports: Ports,
  root: string,
): string {
  if (run.exitCode === null) return "could not be started";
  const base = `exit code ${String(run.exitCode)}`;
  const note = language.failureNote(item, run, ports, root);
  return note === undefined ? base : `${base}: ${note}`;
}

export function commandLine(item: Step): string {
  return [item.tool, ...item.args].join(" ");
}

/** The settings of a project, or the reason they cannot be used. */
export function readProjectSettings(ports: Ports, root: string): LanguageSettings | string {
  const path = join(root, "numenor.json");
  if (!ports.fs.exists(path)) {
    return "numenor.json not found: this project has not adopted the kit (run `numenor init`)";
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(ports.fs.readText(path));
  } catch {
    return "numenor.json is not valid JSON";
  }
  if (!hasCommonSettings(parsed)) return INCOMPLETE_SETTINGS;
  const language = findLanguage(ports.languages, parsed.language);
  if (language === undefined) {
    return `numenor.json names the language ${JSON.stringify(parsed.language)}, which this version of Númenor does not support`;
  }
  return language.parseSettings(parsed);
}

/** The files of `.numenor/` (and any kit-owned regions) that differ from what the installed kit generates. */
function differingFiles(
  ports: Ports,
  root: string,
  kitVersion: string,
  settings: LanguageSettings,
): string[] {
  const language = languageOf(ports.languages, settings);
  const expected = language.kitFiles(ports, kitVersion, settings);
  const files = Object.entries(expected)
    .filter(([path, text]) => {
      const file = join(root, path);
      return !ports.fs.exists(file) || ports.fs.readText(file) !== text;
    })
    .map(([path]) => path);
  const extra = language.extraIntegrityProblems?.(ports, root, kitVersion, settings) ?? [];
  return [...files, ...extra];
}

/** Runs every step of the check in the project at `root`. */
export function runCheckSteps(
  root: string,
  kitVersion: string,
  settings: LanguageSettings,
  ports: Ports,
): { readonly out: string[]; readonly results: StepResult[] } {
  const out: string[] = [];
  const results: StepResult[] = [];
  const language = languageOf(ports.languages, settings);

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

  const runs = new Map<string, StepRun>();
  try {
    for (const item of language.steps(ports, root)) {
      out.push(`$ ${commandLine(item)}`);
      const skipped = language.skipStep(ports, root, item);
      if (skipped !== undefined) {
        out.push(`${item.name}: skipped (${skipped.reason})`, "");
        results.push({ name: item.name, ok: true, skipped: true, detail: skipped.detail });
        continue;
      }
      const run =
        language.runStep?.(ports, root, item) ?? ports.runner.run(item.tool, item.args, root);
      runs.set(item.name, run);
      out.push(...[run.stdout, run.stderr].filter((text) => text !== ""));
      const ok = run.exitCode !== null && language.judgeStep(ports, root, item, run, out);
      if (ok && run.exitCode !== 0)
        out.push(`${item.name}: passed (exit code ${String(run.exitCode)})`);
      const detail = ok
        ? `exit code ${String(run.exitCode)}`
        : stepFailureDetail(language, item, run, ports, root);
      if (!ok) out.push(`${item.name}: FAILED (${detail})`);
      out.push("");
      results.push({ name: item.name, ok, detail });
    }
  } finally {
    language.afterSteps?.(ports, root, settings);
  }

  if (language.extraChecks !== undefined) {
    results.push(...language.extraChecks(ports, root, settings, out));
  }

  const baselines = language.staleEntries(ports, root, settings, runs);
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

  const placement = language.placement(ports, root, settings);
  const { noun, layersDir } = language.describePlacement(settings);
  if (placement.unlisted.length > 0) {
    out.push(
      `${MODULE_PLACEMENT_NAME}: FAILED. New ${noun} outside ${layersDir}/{core,adapters,entrypoints}:`,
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
    results.push({ name: LOOSENING_GUARD_NAME, ok: true, skipped: true, detail: "skipped" });
  } else if (loosening.status === "error") {
    out.push(`${LOOSENING_GUARD_NAME}: FAILED. ${loosening.message}`, "");
    results.push({
      name: LOOSENING_GUARD_NAME,
      ok: false,
      detail: loosening.summary,
      ...(loosening.cause === undefined ? {} : { cause: loosening.cause }),
    });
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

function summaryLine(results: readonly StepResult[]): string {
  const failed = results.filter((result) => !result.ok).length;
  const skipped = results.filter((result) => result.ok && result.skipped === true).length;
  const skippedNote = skipped === 0 ? "" : `, ${String(skipped)} skipped`;
  return failed === 0
    ? `All ${String(results.length - skipped)} steps passed${skippedNote}.`
    : `${String(failed)} of ${String(results.length)} steps failed${skippedNote}.`;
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
    const mark = !result.ok ? "FAILED" : result.skipped === true ? "skipped" : "passed";
    out.push(`  ${mark}  ${result.name}${result.ok ? "" : ` (${result.detail})`}`);
  }
  out.push(summaryLine(results), "");
  return { exitCode: failed.length === 0 ? 0 : 1, stdout: out.join("\n"), stderr: "" };
}
