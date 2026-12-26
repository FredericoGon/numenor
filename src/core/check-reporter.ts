import { CHECK_LOG_PATH, type CheckLog } from "./check-log.ts";
import { checkStepOutput } from "./failure-detail.ts";
import type { LoggedRun, StepResult } from "./languages/language.ts";
import type { Output } from "./ports.ts";

export interface FinishedStep {
  readonly result: StepResult;
  readonly durationMs: number;
  /** The command line that ran, for steps that run a tool. */
  readonly command?: string;
  /** Reason a step was skipped, printed in place of the time on its step line. */
  readonly skipReason?: string;
  readonly stdout?: string;
  readonly stderr?: string;
  /** Tool runs started by a baseline step, recorded in the check log under that step. */
  readonly runs?: readonly LoggedRun[];
  /** Númenor's own lines for this step (failure explanations or pass notes). */
  readonly explanations?: readonly string[];
  /**
   * Replacement for a failing tool step's 100-line tail when the check log is available (printed
   * after `explanations`). When the check log cannot be written, full `stdout` and `stderr` are
   * printed after `explanations` instead.
   */
  readonly printedOutput?: readonly string[];
}

export interface CheckReporter {
  stepStarted(name: string): void;
  stepFinished(step: FinishedStep): void;
  finished(results: readonly StepResult[], totalMs: number): void;
}

const MARK_WIDTH = "skipped".length;
const CLEAR_LINE = "\r\x1b[K";

export function formatDuration(ms: number): string {
  const clamped = Math.max(0, ms);
  const tenths = Math.round(clamped / 100);
  if (tenths < 600) return `${(tenths / 10).toFixed(1)} s`;
  const totalSeconds = Math.round(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes)} min ${String(seconds)} s`;
}

function markOf(result: StepResult): string {
  if (!result.ok) return "FAILED";
  return result.skipped === true ? "skipped" : "passed";
}

function formatStepLine(step: FinishedStep, includeTimeOnSkip: boolean): string {
  const prefix = `${markOf(step.result).padEnd(MARK_WIDTH)}  ${step.result.name}`;
  const time = formatDuration(step.durationMs);
  if (step.result.ok && step.result.skipped === true) {
    const reason = step.skipReason ?? step.result.detail;
    const line = `${prefix} (${reason})`;
    return includeTimeOnSkip ? `${line} (${time})` : line;
  }
  return `${prefix} (${time})`;
}

function withNewline(text: string): string {
  return text.endsWith("\n") ? text : `${text}\n`;
}

function formatExplanations(step: FinishedStep): string {
  if (step.explanations === undefined || step.explanations.length === 0) return "";
  return `${step.explanations.join("\n")}\n`;
}

function formatRawOutput(step: FinishedStep): string {
  let text = "";
  if (step.stdout !== undefined && step.stdout !== "") text += withNewline(step.stdout);
  if (step.stderr !== undefined && step.stderr !== "") text += withNewline(step.stderr);
  return text;
}

/** Everything a step produced, for the check log (and when the log cannot be written). */
function formatLogDetails(step: FinishedStep): string {
  const raw = formatRawOutput(step);
  const explanations = formatExplanations(step);
  return step.printedOutput !== undefined ? explanations + raw : raw + explanations;
}

/** What a failed step prints when the check log is available. */
function formatPrintedDetails(step: FinishedStep): string {
  const explanations = formatExplanations(step);
  if (step.printedOutput !== undefined) {
    const lines = step.printedOutput.length === 0 ? "" : withNewline(step.printedOutput.join("\n"));
    return explanations + lines;
  }
  const output = checkStepOutput({ stdout: step.stdout ?? "", stderr: step.stderr ?? "" });
  return (output === "" ? "" : withNewline(output)) + explanations;
}

function formatLoggedRun(run: LoggedRun): string {
  let text = `$ ${run.command}\n`;
  if (run.stdout !== "") text += withNewline(run.stdout);
  if (run.stderr !== "") text += withNewline(run.stderr);
  return text;
}

function formatLogEntry(step: FinishedStep): string {
  const command = step.command === undefined ? "" : `$ ${step.command}\n`;
  const runs = (step.runs ?? []).map(formatLoggedRun).join("");
  return `${command}${runs}${formatLogDetails(step)}${formatStepLine(step, true)}\n\n`;
}

export function summaryLine(results: readonly StepResult[]): string {
  const failed = results.filter((result) => !result.ok).length;
  const skipped = results.filter((result) => result.ok && result.skipped === true).length;
  const skippedNote = skipped === 0 ? "" : `, ${String(skipped)} skipped`;
  return failed === 0
    ? `All ${String(results.length - skipped)} steps passed${skippedNote}.`
    : `${String(failed)} of ${String(results.length)} steps failed${skippedNote}.`;
}

function formatSummaryLines(results: readonly StepResult[], totalMs: number): string[] {
  const lines = [`Finished in ${formatDuration(totalMs)}.`];
  const failed = results.filter((result) => !result.ok);
  if (failed.length > 0) {
    lines.push("Failed steps:");
    for (const result of failed) {
      const suffix = result.detail === "" ? "" : ` (${result.detail})`;
      lines.push(`  ${result.name}${suffix}`);
    }
  }
  lines.push(summaryLine(results));
  return lines;
}

export interface CheckReporterOptions {
  readonly verbose?: boolean;
  /** Path printed after `Full output:`. Defaults to `CHECK_LOG_PATH`. */
  readonly logPath?: string;
}

export function createCheckReporter(
  output: Output,
  log: CheckLog,
  options?: CheckReporterOptions,
): CheckReporter {
  const verbose = options?.verbose ?? false;
  const logPath = options?.logPath ?? CHECK_LOG_PATH;
  const isTerminal = output.isTerminal;
  let showingRunningLine = false;
  let warned = false;

  function clearRunningLine(): string {
    if (!showingRunningLine) return "";
    showingRunningLine = false;
    return CLEAR_LINE;
  }

  function warnIfFailed(reason: string | undefined): void {
    if (reason === undefined || warned) return;
    warned = true;
    const clear = clearRunningLine();
    if (clear !== "") output.write(clear);
    output.writeError(
      `numenor check: could not write the check log (${reason}); failing steps are printed in full.\n`,
    );
  }

  return {
    stepStarted(name) {
      warnIfFailed(log.start());
      if (isTerminal) {
        output.write(`${"running".padEnd(MARK_WIDTH)}  ${name}`);
        showingRunningLine = true;
      }
    },
    // The log is written before anything is printed, so it stays complete when printing fails.
    stepFinished(step) {
      const entry = formatLogEntry(step);
      warnIfFailed(log.append(entry));
      const clear = clearRunningLine();
      if (verbose) {
        output.write(`${clear}${entry}`);
        return;
      }
      const line = `${clear}${formatStepLine(step, false)}\n`;
      const details = log.available ? formatPrintedDetails(step) : formatLogDetails(step);
      output.write(step.result.ok ? line : `${line}${details}`);
    },
    finished(results, totalMs) {
      const summary = formatSummaryLines(results, totalMs);
      warnIfFailed(log.append(`${summary.join("\n")}\n`));
      const lines = log.available ? [...summary, `Full output: ${logPath}`] : summary;
      output.write(`${verbose ? "" : "\n"}${lines.join("\n")}\n`);
    },
  };
}
