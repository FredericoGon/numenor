import { readProjectSettings } from "./check.ts";
import { debtReport } from "./debt-report.ts";
import type { CliResult } from "./cli.ts";
import type { Ports } from "./ports.ts";
import { findProject } from "./project-folder.ts";
import { describeStale, shrinkBaselines } from "./ratchet.ts";
import { shrinkTypescriptBaselines } from "./typescript-baselines.ts";

function fail(message: string): CliResult {
  return { exitCode: 1, stdout: "", stderr: `numenor baseline: ${message}\n` };
}

export function baseline(
  args: readonly string[],
  cwd: string,
  kitVersion: string,
  ports: Ports,
): CliResult {
  if (args.length !== 1 || (args[0] !== "--shrink" && args[0] !== "--report")) {
    return fail("give exactly one of --report or --shrink");
  }
  const root = findProject(ports, cwd)?.folder;
  if (root === undefined) return fail("not inside a git repository");
  const settings = readProjectSettings(ports, root);
  if (typeof settings === "string") return fail(settings);
  if (args[0] === "--report") {
    return { exitCode: 0, stdout: debtReport(ports, root, settings), stderr: "" };
  }

  const result =
    settings.language === "typescript"
      ? shrinkTypescriptBaselines(ports, root, kitVersion, settings)
      : shrinkBaselines(ports, root, kitVersion, settings);
  if (result.error !== undefined) return fail(result.error);
  if (result.stale.length === 0) {
    return { exitCode: 0, stdout: "Nothing to remove: no baseline entry is stale.\n", stderr: "" };
  }
  const lines = [
    `Removed ${String(result.stale.length)} stale baseline entries:`,
    ...result.stale.map((entry) => `  ${describeStale(entry)}`),
    "",
  ];
  return { exitCode: 0, stdout: lines.join("\n"), stderr: "" };
}
