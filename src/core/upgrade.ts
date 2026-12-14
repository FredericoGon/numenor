import type { CliResult } from "./cli.ts";
import { languageOf } from "./languages/language.ts";
import { readProjectSettings } from "./check.ts";
import type { Ports } from "./ports.ts";
import { findProject } from "./project-folder.ts";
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
  if (ports.git.hasTrackedChanges(root)) {
    return upgradeFailure(
      "the working tree has uncommitted changes to tracked files; commit or stash them first",
    );
  }
  return languageOf(ports.languages, settings).upgrade(root, kitVersion, settings, ports);
}
