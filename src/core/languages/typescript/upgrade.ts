import { join } from "node:path";
import { failureDetail } from "../../failure-detail.ts";
import { indentOf } from "../../init-support.ts";
import type { CliResult } from "../../cli.ts";
import type { Ports } from "../../ports.ts";
import {
  rewriteKitFolder,
  trackChangedFiles,
  upgradeFailure,
  upgradeReport,
} from "../../upgrade-support.ts";
import { addNewTypescriptViolations, ToolFailure, TYPESCRIPT_BASELINE_FILES } from "./baselines.ts";
import { spellOutInclude, unextendTsconfig } from "./configs.ts";
import { generateTypescriptNumenorDir } from "./kit-files.ts";
import { typescriptKit } from "./kit.ts";
import type { TypescriptSettings } from "./settings.ts";

/** Sets the kit-owned `devDependencies` of package.json to the kit's pins; true when it changed. */
function rewriteDevDependencies(ports: Ports, root: string): boolean {
  const path = join(root, "package.json");
  const text = ports.fs.readText(path);
  let manifest: Record<string, unknown>;
  try {
    manifest = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error("package.json is not valid JSON");
  }
  const dev =
    typeof manifest.devDependencies === "object" && manifest.devDependencies !== null
      ? (manifest.devDependencies as Record<string, unknown>)
      : {};
  const devDependencies = Object.fromEntries(
    Object.entries({ ...dev, ...typescriptKit(ports).versions }).sort(([a], [b]) =>
      a.localeCompare(b, "en"),
    ),
  );
  const next = `${JSON.stringify({ ...manifest, devDependencies }, null, indentOf(text))}${text.endsWith("\n") ? "\n" : ""}`;
  if (next === text) return false;
  ports.fs.writeText(path, next);
  return true;
}

/**
 * Númenor 0.3.0 made the project's tsconfig extend the kit's. The kit's now extends the project's
 * and is used only by the check, so the old link is removed. True when the file changed.
 */
function repairTsconfig(ports: Ports, root: string): boolean {
  const path = join(root, "tsconfig.json");
  if (!ports.fs.exists(path)) return false;
  const text = ports.fs.readText(path);
  const next = spellOutInclude(unextendTsconfig(text), "tsconfig.json");
  if (next === text) return false;
  ports.fs.writeText(path, next);
  return true;
}

export function upgradeTypescript(
  root: string,
  kitVersion: string,
  settings: TypescriptSettings,
  ports: Ports,
): CliResult {
  if (!ports.fs.exists(join(root, "package.json"))) return upgradeFailure("package.json not found");
  const changed = rewriteKitFolder(
    ports,
    root,
    generateTypescriptNumenorDir(kitVersion, typescriptKit(ports), settings),
  );
  if (repairTsconfig(ports, root)) changed.push("tsconfig.json (no longer extends the kit's)");
  try {
    if (rewriteDevDependencies(ports, root)) changed.push("package.json (kit devDependencies)");
  } catch (error) {
    return upgradeFailure(error instanceof Error ? error.message : String(error));
  }
  const install = ports.runner.run("npm", ["install"], root);
  if (install.exitCode !== 0) {
    return upgradeFailure(
      `the kit-owned files were rewritten, but \`npm install\` failed:\n${failureDetail("npm", install)}`,
    );
  }
  try {
    const { result: added, changed: changedBaselines } = trackChangedFiles(
      ports,
      root,
      TYPESCRIPT_BASELINE_FILES,
      () => addNewTypescriptViolations(ports, root),
    );
    return upgradeReport({
      kitVersion,
      changed,
      lock: "package-lock.json (npm install)",
      changedBaselines,
      added,
    });
  } catch (error) {
    if (error instanceof ToolFailure) {
      return upgradeFailure(
        `the kit-owned files were rewritten, but the baselines could not be updated: ${error.message}`,
      );
    }
    throw error;
  }
}
