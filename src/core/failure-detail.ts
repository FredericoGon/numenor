import type { RunResult } from "./ports.ts";

const TAIL_LINES = 20;
const JVM_PICKED_UP = /^(?:NOTE:\s+)?Picked up [A-Z0-9_]+:/;
const NPM_RUN_NOTICE = "npm notice run ";
const MAVEN_BINARY = /^(?:mvn|mvnw)(?:\.(?:cmd|bat|sh))?$/i;
const MAVEN_BOILERPLATE =
  /^(?:BUILD FAILURE|-> \[Help \d+\]|To see the full stack trace|Re-run Maven|For more information|\[Help \d+\]\s)/;

/** Whether `tool` invokes Maven (`mvn` or `./mvnw`, with or without a path or script extension). */
export function isMavenTool(tool: string): boolean {
  const name = tool.replaceAll("\\", "/").split("/").at(-1) ?? "";
  return MAVEN_BINARY.test(name);
}

function isNpmRunNotice(line: string): boolean {
  return line.startsWith(NPM_RUN_NOTICE);
}

function stripStderrPreamble(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => !JVM_PICKED_UP.test(line) && !isNpmRunNotice(line))
    .join("\n")
    .trim();
}

function lastLines(text: string, limit = TAIL_LINES): string {
  const trimmed = text.trim();
  if (trimmed === "") return "";
  return trimmed.split(/\r?\n/).slice(-limit).join("\n").trim();
}

/** The most lines of a failed tool step's output that the check prints. */
export const CHECK_OUTPUT_LINES = 100;

function outputLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/**
 * The output of a failed tool step as the check prints it: the last 100 lines of standard output
 * followed by standard error (without npm's `npm notice run ` lines), counted together. When lines
 * were left out, the first line says how many. Empty when nothing remains. The check log keeps all
 * of it.
 */
export function checkStepOutput(output: {
  readonly stdout: string;
  readonly stderr: string;
}): string {
  const stderr = outputLines(output.stderr).filter((line) => !isNpmRunNotice(line));
  const lines = [...outputLines(output.stdout), ...stderr];
  const omitted = lines.length - CHECK_OUTPUT_LINES;
  if (omitted <= 0) return lines.join("\n");
  const noun = omitted === 1 ? "line" : "lines";
  const note = `(${String(omitted)} earlier ${noun} left out; the check log has them all)`;
  return [note, ...lines.slice(omitted)].join("\n");
}

/**
 * Turns a failed tool run into the detail shown to the user.
 *
 * - For Maven: the `[ERROR]` lines of stdout, else the last 20 lines of stdout and stderr
 *   (with JVM `Picked up ...` and `npm notice run ` lines stripped from stderr).
 * - For other tools: stderr without JVM `Picked up ...` or `npm notice run ` lines, else the last
 *   20 lines of stdout.
 */
export function failureDetail(tool: string, run: RunResult): string {
  if (isMavenTool(tool)) {
    const errors = run.stdout.split(/\r?\n/).filter((line) => line.startsWith("[ERROR]"));
    if (errors.some((line) => line.slice("[ERROR]".length).trim() !== "")) {
      return errors.join("\n").trim();
    }
    const combined = [run.stdout.trim(), stripStderrPreamble(run.stderr)]
      .filter((text) => text !== "")
      .join("\n");
    return lastLines(combined);
  }
  const stderr = stripStderrPreamble(run.stderr);
  if (stderr !== "") return stderr;
  return lastLines(run.stdout);
}

/** One-line summary of a failed run for a check step's failure note, or undefined when empty. */
export function failureSummaryLine(tool: string, run: RunResult): string | undefined {
  const detail = failureDetail(tool, run);
  if (detail === "") return undefined;
  const lines = detail.split(/\r?\n/);
  if (isMavenTool(tool)) {
    if (lines.some((line) => line.startsWith("[ERROR]"))) {
      const cleaned = lines
        .map((line) =>
          line
            .replace(/^(?:\[ERROR\]\s*)+/, "")
            .replace(/\s*->\s*\[Help \d+\]$/, "")
            .trim(),
        )
        .filter((line) => line !== "" && !MAVEN_BOILERPLATE.test(line));
      const goal = cleaned.find((line) => line.startsWith("Failed to execute goal "));
      if (goal !== undefined) return goal;
      if (cleaned[0] !== undefined) return cleaned[0];
    }
    return lines
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .at(-1);
  }
  return lines.map((line) => line.trim()).find((line) => line !== "");
}
