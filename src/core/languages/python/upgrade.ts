import { join } from "node:path";
import type { CliResult } from "../../cli.ts";
import { failureDetail } from "../../failure-detail.ts";
import type { Ports } from "../../ports.ts";
import {
  rewriteKitFolder,
  trackChangedFiles,
  upgradeFailure,
  upgradeReport,
} from "../../upgrade-support.ts";
import { dependencyPins, generateNumenorDir } from "./kit-files.ts";
import { pythonKit } from "./kit.ts";
import { addNewViolations, pythonBaselineFiles, ToolFailure } from "./ratchet.ts";
import type { PythonSettings } from "./settings.ts";
import { setStringArray } from "./toml-text.ts";

/** Sets the pins of the kit-owned `numenor` dependency group; true when pyproject.toml changed. */
function rewriteDependencyGroup(ports: Ports, root: string): boolean {
  const path = join(root, "pyproject.toml");
  const text = ports.fs.readText(path);
  const next = setStringArray(
    text,
    "dependency-groups",
    "numenor",
    dependencyPins(pythonKit(ports)),
  );
  if (next === text) return false;
  ports.fs.writeText(path, next);
  return true;
}

export function upgradePython(
  root: string,
  kitVersion: string,
  settings: PythonSettings,
  ports: Ports,
): CliResult {
  if (!ports.fs.exists(join(root, "pyproject.toml")))
    return upgradeFailure("pyproject.toml not found");

  const changed = rewriteKitFolder(
    ports,
    root,
    generateNumenorDir(kitVersion, pythonKit(ports), settings),
  );
  if (rewriteDependencyGroup(ports, root))
    changed.push("pyproject.toml (numenor dependency group)");

  const lock = ports.runner.run("uv", ["lock"], root);
  if (lock.exitCode !== 0) {
    return upgradeFailure(
      `the kit-owned files were rewritten, but \`uv lock\` failed:\n${failureDetail("uv", lock)}`,
    );
  }
  let added: string[];
  let changedBaselines: string[];
  try {
    ({ result: added, changed: changedBaselines } = trackChangedFiles(
      ports,
      root,
      pythonBaselineFiles(ports, root),
      () => addNewViolations(ports, root),
    ));
  } catch (error) {
    if (error instanceof ToolFailure) {
      return upgradeFailure(
        `the kit-owned files were rewritten, but the baselines could not be updated: ${error.message}`,
      );
    }
    throw error;
  }

  return upgradeReport({
    kitVersion,
    changed,
    lock: "uv.lock (uv lock)",
    changedBaselines,
    added,
  });
}
