import type { CliResult } from "../cli.ts";
import type { InitResult } from "../init-support.ts";
import type { Ports, RunResult } from "../ports.ts";
import type { LanguageSettings } from "../settings.ts";
import type { StaleEntry } from "../stale-entry.ts";

/** One tool run of the check. */
export interface Step {
  readonly name: string;
  readonly tool: string;
  readonly args: readonly string[];
  /** Exit codes that count as passed; only 0 when absent. */
  readonly passCodes?: readonly number[];
}

/** The result of running a step, optionally carrying extra data from a custom step runner. */
export interface StepRun extends RunResult {
  /** The command line that ran, when a custom step runner overrides the step's default args. */
  readonly command?: string;
  readonly files?: readonly string[];
  /** Stale-entry measurement collected by the step itself, reused by its baseline step. */
  readonly stale?: StaleReport;
}

/** The result of judging a finished tool step, with any lines Númenor adds. */
export interface StepJudgement {
  readonly ok: boolean;
  /** Númenor's own lines for this step (failure explanations or pass notes). */
  readonly lines?: readonly string[];
  /**
   * Lines to print in place of the failing tool's 100-line tail when the check log is available
   * (for example, only the errors a baseline does not cover). When omitted, the check prints the
   * last 100 lines of the tool's output. When the check log cannot be written, the tool's full
   * output is printed after `lines` instead.
   */
  readonly printedOutput?: readonly string[];
}

/** The outcome of one language-specific check that runs after the tool steps. */
export interface ExtraCheckOutcome {
  readonly ok: boolean;
  readonly detail: string;
  readonly skipped?: boolean;
  readonly skipReason?: string;
  readonly cause?: string;
  readonly lines?: readonly string[];
}

/** A language-specific check that runs after the tool steps (for example `@NullMarked`). */
export interface ExtraCheck {
  readonly name: string;
  run(): ExtraCheckOutcome;
}

export interface StepResult {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
  /** The step did not run; it counts as ok but is reported as skipped. */
  readonly skipped?: boolean;
  /** Why the step failed and how to fix it, when the step itself can tell. */
  readonly cause?: string;
}

export interface ModulePlacement {
  /** Code outside the layers that is not in `legacyModules`. */
  readonly unlisted: readonly string[];
  /** Entries in `legacyModules` that no longer exist on disk. */
  readonly stale: readonly string[];
}

/** One of the three tool baselines the check measures for stale entries. */
export type StaleBaselineKind = "lint" | "format" | "types";

/** One tool run made while measuring a baseline, recorded for the check log. */
export interface LoggedRun {
  readonly command: string;
  readonly stdout: string;
  readonly stderr: string;
}

/** Baseline entries that no longer match a violation. */
export interface StaleReport {
  readonly stale: readonly StaleEntry[];
  /** Set when a tool could not be run; the stale entries are then unknown. */
  readonly error?: string;
  /** Tool runs started to measure this baseline, in order (for the check log). */
  readonly runs?: readonly LoggedRun[];
}

/** Where a language reports what its baselines still hold; the engine lays the report out. */
export interface DebtSink {
  format(file: string): void;
  lint(file: string, rule: string, count: number): void;
  types(file: string, code: string, count: number): void;
  architecture(file: string): void;
}

/** The text of a file of the project, or undefined when it is absent. */
export type ReadFile = (relPath: string) => string | undefined;

export type LooseningFindings =
  | { readonly status: "found"; readonly loosenings: readonly string[] }
  | { readonly status: "error"; readonly message: string; readonly summary: string };

/** The code of the language's `numenor.json` text, the check's steps and the kit's files. */
export interface Language<S extends LanguageSettings = LanguageSettings> {
  /** The key in the registry and the value of `settings.language`. */
  readonly id: string;
  /** The flag that asks `numenor init` for this language. */
  readonly initFlag: string;

  /** The settings in a parsed `numenor.json`, or the reason they cannot be used. */
  parseSettings(parsed: Record<string, unknown>): S | string;
  serializeSettings(settings: S): string;
  /** The kit-owned files, by path relative to the project folder. */
  kitFiles(ports: Ports, kitVersion: string, settings: S): Readonly<Record<string, string>>;
  /** Kit-owned regions outside `.numenor/` that differ from what the kit generates, if any. */
  extraIntegrityProblems?(
    ports: Ports,
    root: string,
    kitVersion: string,
    settings: S,
  ): readonly string[];

  /** The tool steps of the check, in the order they run. */
  steps(ports: Ports, root: string): readonly Step[];
  /** Why a step counts as passed without running, or undefined to run it. */
  skipStep(
    ports: Ports,
    root: string,
    step: Step,
  ): { readonly reason: string; readonly detail: string } | undefined;
  /** Runs one step when it cannot run directly via `ports.runner.run` in `root`. */
  runStep?(ports: Ports, root: string, step: Step): StepRun;
  /** Whether a finished step passed, with any explanatory lines for the reporter. */
  judgeStep(ports: Ports, root: string, step: Step, run: StepRun): StepJudgement;
  /** What the output of a failed step adds to "exit code N", or undefined when it adds nothing. */
  failureNote(step: Step, run: StepRun, ports: Ports, root: string): string | undefined;
  /** Runs after the tool steps finish, whether they passed or failed. */
  afterSteps?(ports: Ports, root: string, settings: S): void;
  /** Language-specific checks that run after the tool steps (for example `@NullMarked`). */
  extraChecks?(ports: Ports, root: string, settings: S): readonly ExtraCheck[];

  /**
   * Stale entries of one baseline (`lint`, `format` or `types`), plus any tool runs started to
   * measure it; `runs` are the earlier tool steps' results by name.
   */
  staleEntries(
    ports: Ports,
    root: string,
    settings: S,
    kind: StaleBaselineKind,
    runs: ReadonlyMap<string, StepRun>,
  ): StaleReport;
  shrinkBaselines(ports: Ports, root: string, kitVersion: string, settings: S): StaleReport;
  /** Reports everything the baselines and `legacyModules` still hold. */
  debt(ports: Ports, root: string, settings: S, sink: DebtSink): void;

  placement(ports: Ports, root: string, settings: S): ModulePlacement;
  /** The nouns of the placement message: what is placed, and where the layers are. */
  describePlacement(settings: S): { readonly noun: string; readonly layersDir: string };

  /** Files, besides `.numenor/`, that an upgrade of the kit alone may change. */
  upgradeFiles(ports: Ports, root: string): readonly string[];
  /** What the branch loosened since `mergeBase`, as lines the guard sorts and fingerprints. */
  looseningFindings(
    ports: Ports,
    root: string,
    settings: S,
    mergeBase: string,
    upgradeOnly: boolean,
  ): LooseningFindings;

  init(args: readonly string[], cwd: string, kitVersion: string, ports: Ports): InitResult;
  upgrade(root: string, kitVersion: string, settings: S, ports: Ports): CliResult;
}

/** The languages by `settings.language`; there is no default. */
export type LanguageRegistry = Readonly<Record<string, Language>>;

/** The language for `id`, or undefined when the registry has none. */
export function findLanguage(registry: LanguageRegistry, id: unknown): Language | undefined {
  return typeof id === "string" && Object.hasOwn(registry, id) ? registry[id] : undefined;
}

/**
 * The language of settings that `readProjectSettings` returned, which has already checked that the
 * registry holds it.
 */
export function languageOf(registry: LanguageRegistry, settings: LanguageSettings): Language {
  const language = findLanguage(registry, settings.language);
  if (language === undefined) throw new Error(`no language "${settings.language}" is registered`);
  return language;
}
