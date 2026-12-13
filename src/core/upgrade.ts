import { join } from "node:path";
import { readSettings } from "./check.ts";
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

export function upgrade(
  args: readonly string[],
  cwd: string,
  kitVersion: string,
  ports: Ports,
): CliResult {
  if (args.length > 0) return fail(`unknown argument: ${args[0] ?? ""}`);
  const root = findProject(ports, cwd)?.folder;
  if (root === undefined) return fail("not inside a git repository");
  const settings = readSettings(ports, root);
  if (typeof settings === "string") return fail(settings);
  if (ports.git.hasTrackedChanges(root)) {
    return fail(
      "the working tree has uncommitted changes to tracked files; commit or stash them first",
    );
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

  const lines = [
    `Númenor upgraded to ${kitVersion}. Rewrote kit-owned files:`,
    ...(changed.length > 0 ? changed.map((file) => `  ${file}`) : ["  (none: already up to date)"]),
    "  uv.lock (uv lock)",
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
