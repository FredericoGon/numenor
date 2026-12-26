import { join } from "node:path";
import { createCheckLog, printedCheckLogPath } from "./check-log.ts";
import { createCheckReporter, type CheckReporter } from "./check-reporter.ts";
import { evaluateLooseningGuard, formatLooseningFailure } from "./loosening.ts";
import {
  findLanguage,
  languageOf,
  type Language,
  type Step,
  type StepJudgement,
  type StepResult,
  type StepRun,
} from "./languages/language.ts";
export type { StepResult } from "./languages/language.ts";
import type { Clock, Ports } from "./ports.ts";
import { hasCommonSettings, INCOMPLETE_SETTINGS, type LanguageSettings } from "./settings.ts";
import { describeStale } from "./stale-entry.ts";
import { findProject, type ProjectLocation } from "./project-folder.ts";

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

function elapsedMs(clock: Clock, start: number): number {
  return Math.max(0, clock.now() - start);
}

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

/** Runs every step of the check in the project at `location.folder`. */
export function runCheckSteps(
  location: ProjectLocation,
  kitVersion: string,
  settings: LanguageSettings,
  ports: Ports,
  reporter: CheckReporter = createCheckReporter(
    ports.output,
    createCheckLog(ports.fs, location.folder),
    { logPath: printedCheckLogPath(location) },
  ),
): { readonly results: StepResult[] } {
  const root = location.folder;
  const results: StepResult[] = [];
  const language = languageOf(ports.languages, settings);
  const checkStart = ports.clock.now();

  reporter.stepStarted(INTEGRITY_NAME);
  const integrityStart = ports.clock.now();
  const differing = differingFiles(ports, root, kitVersion, settings);
  const integrityExplanations =
    differing.length > 0
      ? [
          `${INTEGRITY_NAME}: FAILED. These files differ from what Númenor ${kitVersion} generates:`,
          ...differing.map((file) => `  ${file}`),
          "Do not edit them; run `numenor upgrade` to rewrite them.",
        ]
      : [];
  const integrityResult: StepResult = {
    name: INTEGRITY_NAME,
    ok: differing.length === 0,
    detail: differing.join(", "),
  };
  results.push(integrityResult);
  reporter.stepFinished({
    result: integrityResult,
    durationMs: elapsedMs(ports.clock, integrityStart),
    explanations: integrityExplanations,
  });

  const runs = new Map<string, StepRun>();
  try {
    for (const item of language.steps(ports, root)) {
      reporter.stepStarted(item.name);
      const stepStart = ports.clock.now();
      const skipped = language.skipStep(ports, root, item);
      if (skipped !== undefined) {
        const result: StepResult = {
          name: item.name,
          ok: true,
          skipped: true,
          detail: skipped.detail,
        };
        results.push(result);
        reporter.stepFinished({
          result,
          durationMs: elapsedMs(ports.clock, stepStart),
          skipReason: skipped.reason,
        });
        continue;
      }
      const run: StepRun =
        language.runStep?.(ports, root, item) ?? ports.runner.run(item.tool, item.args, root);
      runs.set(item.name, run);
      const judgement: StepJudgement =
        run.exitCode === null ? { ok: false } : language.judgeStep(ports, root, item, run);
      const ok = judgement.ok;
      const explanations = [...(judgement.lines ?? [])];
      if (ok && run.exitCode !== 0) {
        explanations.push(`${item.name}: passed (exit code ${String(run.exitCode)})`);
      }
      const detail = ok
        ? `exit code ${String(run.exitCode)}`
        : stepFailureDetail(language, item, run, ports, root);
      const result: StepResult = { name: item.name, ok, detail };
      results.push(result);
      reporter.stepFinished({
        result,
        durationMs: elapsedMs(ports.clock, stepStart),
        command: run.command ?? commandLine(item),
        stdout: run.stdout,
        stderr: run.stderr,
        explanations,
        ...(judgement.printedOutput === undefined
          ? {}
          : { printedOutput: judgement.printedOutput }),
      });
    }
  } finally {
    language.afterSteps?.(ports, root, settings);
  }

  for (const extra of language.extraChecks?.(ports, root, settings) ?? []) {
    reporter.stepStarted(extra.name);
    const extraStart = ports.clock.now();
    const outcome = extra.run();
    const result: StepResult = {
      name: extra.name,
      ok: outcome.ok,
      detail: outcome.detail,
      ...(outcome.skipped === undefined ? {} : { skipped: outcome.skipped }),
      ...(outcome.cause === undefined ? {} : { cause: outcome.cause }),
    };
    results.push(result);
    reporter.stepFinished({
      result,
      durationMs: elapsedMs(ports.clock, extraStart),
      ...(outcome.skipReason === undefined ? {} : { skipReason: outcome.skipReason }),
      explanations: outcome.lines ?? [],
    });
  }

  for (const kind of BASELINE_STEPS) {
    reporter.stepStarted(kind.name);
    const baselineStart = ports.clock.now();
    const report = language.staleEntries(ports, root, settings, kind.kind, runs);
    const unknown = report.error !== undefined;
    const explanations: string[] = [];
    if (unknown) {
      explanations.push(`${kind.name}: could not be measured: ${report.error}`);
    } else if (report.stale.length > 0) {
      explanations.push(
        `${kind.name}: FAILED. These entries no longer match a violation:`,
        ...report.stale.map((entry) => `  ${describeStale(entry)}`),
        "Run `numenor baseline --shrink` to remove them.",
      );
    }
    const result: StepResult = {
      name: kind.name,
      ok: !unknown && report.stale.length === 0,
      detail: unknown ? "could not be measured" : `${String(report.stale.length)} stale`,
    };
    results.push(result);
    reporter.stepFinished({
      result,
      durationMs: elapsedMs(ports.clock, baselineStart),
      ...(report.runs !== undefined && report.runs.length > 0 ? { runs: report.runs } : {}),
      explanations,
    });
  }

  reporter.stepStarted(MODULE_PLACEMENT_NAME);
  const placementStart = ports.clock.now();
  const placement = language.placement(ports, root, settings);
  const { noun, layersDir } = language.describePlacement(settings);
  const placementExplanations: string[] = [];
  if (placement.unlisted.length > 0) {
    placementExplanations.push(
      `${MODULE_PLACEMENT_NAME}: FAILED. New ${noun} outside ${layersDir}/{core,adapters,entrypoints}:`,
      ...placement.unlisted.map((mod) => `  ${mod}`),
      "Move new code into core, adapters or entrypoints.",
    );
  }
  if (placement.stale.length > 0) {
    placementExplanations.push(
      `${MODULE_PLACEMENT_NAME}: FAILED. These legacy modules no longer exist:`,
      ...placement.stale.map((mod) => `  ${describeStale({ kind: "architecture", file: mod })}`),
      "Run `numenor baseline --shrink` to remove them.",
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
  const placementResult: StepResult = {
    name: MODULE_PLACEMENT_NAME,
    ok: placement.unlisted.length === 0 && placement.stale.length === 0,
    detail: placementDetail,
  };
  results.push(placementResult);
  reporter.stepFinished({
    result: placementResult,
    durationMs: elapsedMs(ports.clock, placementStart),
    explanations: placementExplanations,
  });

  reporter.stepStarted(LOOSENING_GUARD_NAME);
  const looseningStart = ports.clock.now();
  const loosening = evaluateLooseningGuard(ports, root, settings);
  if (loosening.status === "skipped") {
    const result: StepResult = {
      name: LOOSENING_GUARD_NAME,
      ok: true,
      skipped: true,
      detail: "skipped",
    };
    results.push(result);
    reporter.stepFinished({
      result,
      durationMs: elapsedMs(ports.clock, looseningStart),
      skipReason: loosening.note,
    });
  } else if (loosening.status === "error") {
    const result: StepResult = {
      name: LOOSENING_GUARD_NAME,
      ok: false,
      detail: loosening.summary,
      ...(loosening.cause === undefined ? {} : { cause: loosening.cause }),
    };
    results.push(result);
    reporter.stepFinished({
      result,
      durationMs: elapsedMs(ports.clock, looseningStart),
      explanations: [`${LOOSENING_GUARD_NAME}: FAILED. ${loosening.message}`],
    });
  } else if (loosening.status === "failed") {
    const result: StepResult = {
      name: LOOSENING_GUARD_NAME,
      ok: false,
      detail: `${String(loosening.loosenings.length)} unapproved`,
    };
    results.push(result);
    reporter.stepFinished({
      result,
      durationMs: elapsedMs(ports.clock, looseningStart),
      explanations: formatLooseningFailure(LOOSENING_GUARD_NAME, loosening),
    });
  } else {
    const explanations =
      loosening.approvedBy === undefined
        ? []
        : [
            `${LOOSENING_GUARD_NAME}: ${String(loosening.count)} loosening(s) approved in ${loosening.approvedBy}.`,
          ];
    const result: StepResult = { name: LOOSENING_GUARD_NAME, ok: true, detail: "" };
    results.push(result);
    reporter.stepFinished({
      result,
      durationMs: elapsedMs(ports.clock, looseningStart),
      explanations,
    });
  }

  reporter.finished(results, elapsedMs(ports.clock, checkStart));
  return { results };
}

function parseCheckArgs(args: readonly string[]): { readonly verbose: boolean } | string {
  let verbose = false;
  for (const arg of args) {
    if (arg === "--verbose") {
      verbose = true;
    } else {
      return arg;
    }
  }
  return { verbose };
}

export function check(
  args: readonly string[],
  cwd: string,
  kitVersion: string,
  ports: Ports,
  usageText?: string,
): CheckResult {
  const parsed = parseCheckArgs(args);
  if (typeof parsed === "string") {
    const suffix = usageText === undefined ? "" : `\n${usageText}`;
    return {
      exitCode: 1,
      stdout: "",
      stderr: `numenor check: unknown option ${parsed}\n${suffix}`,
    };
  }
  const location = findProject(ports, cwd);
  if (location === undefined) {
    return { exitCode: 1, stdout: "", stderr: "numenor check: not inside a git repository\n" };
  }
  const settings = readProjectSettings(ports, location.folder);
  if (typeof settings === "string") {
    return { exitCode: 1, stdout: "", stderr: `numenor check: ${settings}\n` };
  }
  const reporter = createCheckReporter(ports.output, createCheckLog(ports.fs, location.folder), {
    verbose: parsed.verbose,
    logPath: printedCheckLogPath(location),
  });
  const { results } = runCheckSteps(location, kitVersion, settings, ports, reporter);
  const failed = results.some((result) => !result.ok);
  return { exitCode: failed ? 1 : 0, stdout: "", stderr: "" };
}
