import { join } from "node:path";
import { readProjectSettings } from "./check.ts";
import { indentOf } from "./init-support.ts";
import type { TypescriptSettings } from "./settings.ts";
import {
  addNewTypescriptViolations,
  ToolFailure as TypescriptToolFailure,
} from "./typescript-baselines.ts";
import { generateTypescriptNumenorDir } from "./typescript-kit-files.ts";
import { spellOutInclude, unextendTsconfig } from "./typescript-configs.ts";
import type { CliResult } from "./cli.ts";
import { dependencyPins, generateNumenorDir } from "./kit-files.ts";
import type { FileSystem, Ports } from "./ports.ts";
import { addNewViolations, ToolFailure } from "./ratchet.ts";
import { setStringArray } from "./toml-text.ts";
import { findProject } from "./project-folder.ts";

const KIT_DIR = ".numenor";

function fail(message: string): CliResult {
  return { exitCode: 1, stdout: "", stderr: `numenor upgrade: ${message}\n` };
}

/** Every file under `dir`, as a path relative to `root`. */
function filesUnder(fs: FileSystem, root: string, dir: string): string[] {
  return fs.readDirectory(join(root, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    return fs.isDirectory(join(root, rel)) ? filesUnder(fs, root, rel) : [rel];
  });
}

/** Rewrites `.numenor/` for the installed kit; returns the files it added, changed or removed. */
function rewriteKitFolder(
  ports: Ports,
  root: string,
  expected: Readonly<Record<string, string>>,
): string[] {
  const changed: string[] = [];
  for (const [path, text] of Object.entries(expected)) {
    const file = join(root, path);
    if (ports.fs.exists(file) && ports.fs.readText(file) === text) continue;
    ports.fs.writeText(file, text);
    changed.push(path);
  }
  for (const path of filesUnder(ports.fs, root, KIT_DIR)) {
    if (expected[path] !== undefined) continue;
    ports.fs.remove(join(root, path));
    changed.push(`${path} (removed)`);
  }
  return changed;
}

/** Sets the pins of the kit-owned `numenor` dependency group; true when pyproject.toml changed. */
function rewriteDependencyGroup(ports: Ports, root: string): boolean {
  const path = join(root, "pyproject.toml");
  const text = ports.fs.readText(path);
  const next = setStringArray(
    text,
    "dependency-groups",
    "numenor",
    dependencyPins(ports.pythonKit()),
  );
  if (next === text) return false;
  ports.fs.writeText(path, next);
  return true;
}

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
    Object.entries({ ...dev, ...ports.typescriptKit().versions }).sort(([a], [b]) =>
      a.localeCompare(b, "en"),
    ),
  );
  const next = `${JSON.stringify({ ...manifest, devDependencies }, null, indentOf(text))}${text.endsWith("\n") ? "\n" : ""}`;
  if (next === text) return false;
  ports.fs.writeText(path, next);
  return true;
}

function report(
  kitVersion: string,
  changed: readonly string[],
  lock: string,
  added: readonly string[],
): CliResult {
  const lines = [
    `Númenor upgraded to ${kitVersion}. Rewrote kit-owned files:`,
    ...(changed.length > 0 ? changed.map((file) => `  ${file}`) : ["  (none: already up to date)"]),
    `  ${lock}`,
    "",
    added.length > 0
      ? `Added ${String(added.length)} violations the new version finds to the baselines:`
      : "The new version finds no new violations: no baseline grew.",
    ...added.map((entry) => `  ${entry}`),
    "",
    "Next: review the changes and commit them on an upgrade-only branch.",
    "",
  ];
  return { exitCode: 0, stdout: lines.join("\n"), stderr: "" };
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

function upgradeTypescript(
  root: string,
  kitVersion: string,
  settings: TypescriptSettings,
  ports: Ports,
): CliResult {
  if (!ports.fs.exists(join(root, "package.json"))) return fail("package.json not found");
  const changed = rewriteKitFolder(
    ports,
    root,
    generateTypescriptNumenorDir(kitVersion, ports.typescriptKit(), settings),
  );
  if (repairTsconfig(ports, root)) changed.push("tsconfig.json (no longer extends the kit's)");
  try {
    if (rewriteDevDependencies(ports, root)) changed.push("package.json (kit devDependencies)");
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
  const install = ports.runner.run("npm", ["install"], root);
  if (install.exitCode !== 0) {
    return fail(
      `the kit-owned files were rewritten, but \`npm install\` failed:\n${install.stderr.trim()}`,
    );
  }
  try {
    const added = addNewTypescriptViolations(ports, root);
    return report(kitVersion, changed, "package-lock.json (npm install)", added);
  } catch (error) {
    if (error instanceof TypescriptToolFailure) {
      return fail(
        `the kit-owned files were rewritten, but the baselines could not be updated: ${error.message}`,
      );
    }
    throw error;
  }
}

export function upgrade(
  args: readonly string[],
  cwd: string,
  kitVersion: string,
  ports: Ports,
): CliResult {
  if (args.length > 0) return fail(`unknown argument: ${args[0] ?? ""}`);
  const root = findProject(ports, cwd)?.folder;
  if (root === undefined) return fail("not inside a git repository");
  const settings = readProjectSettings(ports, root);
  if (typeof settings === "string") return fail(settings);
  if (ports.git.hasTrackedChanges(root)) {
    return fail(
      "the working tree has uncommitted changes to tracked files; commit or stash them first",
    );
  }
  if (settings.language === "typescript") {
    return upgradeTypescript(root, kitVersion, settings, ports);
  }
  if (!ports.fs.exists(join(root, "pyproject.toml"))) return fail("pyproject.toml not found");

  const changed = rewriteKitFolder(
    ports,
    root,
    generateNumenorDir(kitVersion, ports.pythonKit(), settings),
  );
  if (rewriteDependencyGroup(ports, root))
    changed.push("pyproject.toml (numenor dependency group)");

  const lock = ports.runner.run("uv", ["lock"], root);
  if (lock.exitCode !== 0) {
    return fail(
      `the kit-owned files were rewritten, but \`uv lock\` failed:\n${lock.stderr.trim()}`,
    );
  }
  let added: string[];
  try {
    added = addNewViolations(ports, root);
  } catch (error) {
    if (error instanceof ToolFailure) {
      return fail(
        `the kit-owned files were rewritten, but the baselines could not be updated: ${error.message}`,
      );
    }
    throw error;
  }

  return report(kitVersion, changed, "uv.lock (uv lock)", added);
}
