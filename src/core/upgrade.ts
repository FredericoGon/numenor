import type { CliResult } from "./cli.ts";
import { languageOf } from "./languages/language.ts";
import { readProjectSettings } from "./check.ts";
import type { Ports } from "./ports.ts";
import { trackWrites, withWarnings, writeWarnings } from "./ignored-files.ts";
import { findProject } from "./project-folder.ts";
import { uncommittedChangesProblem } from "./uncommitted-changes.ts";
import { upgradeFailure } from "./upgrade-support.ts";

export function upgrade(
  args: readonly string[],
  cwd: string,
  kitVersion: string,
  ports: Ports,
): CliResult {
  if (args.length > 0) return upgradeFailure(`unknown argument: ${args[0] ?? ""}`);
  const root = findProject(ports, cwd)?.folder;
  if (root === undefined) return upgradeFailure("not inside a git repository");
  const settings = readProjectSettings(ports, root);
  if (typeof settings === "string") return upgradeFailure(settings);
  const uncommitted = uncommittedChangesProblem(ports, root);
  if (uncommitted !== undefined) return upgradeFailure(uncommitted);
  const tracked = trackWrites(ports);
  const result = languageOf(ports.languages, settings).upgrade(
    root,
    kitVersion,
    settings,
    tracked.ports,
  );
  if (result.exitCode !== 0) return result;
  const warnings = writeWarnings(ports, root, tracked.written);
  return { ...result, stdout: withWarnings(result.stdout, warnings) };
}
