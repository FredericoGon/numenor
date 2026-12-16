import { join } from "node:path";
import type { CliResult } from "./cli.ts";
import type { FileSystem, Ports } from "./ports.ts";

const KIT_DIR = ".numenor";

export function upgradeFailure(message: string): CliResult {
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
export function rewriteKitFolder(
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

/** `neverBaselined` lists violations the check fails on and no baseline can hold. */
export function upgradeReport(
  kitVersion: string,
  changed: readonly string[],
  lock: string | undefined,
  added: readonly string[],
  neverBaselined: readonly string[] = [],
): CliResult {
  const nothingAdded =
    neverBaselined.length > 0
      ? "No baseline grew."
      : "The new version finds no new violations: no baseline grew.";
  const lines = [
    `Númenor upgraded to ${kitVersion}. Rewrote kit-owned files:`,
    ...(changed.length > 0 ? changed.map((file) => `  ${file}`) : ["  (none: already up to date)"]),
    ...(lock === undefined ? [] : [`  ${lock}`]),
    "",
    added.length > 0
      ? `Added ${String(added.length)} violations the new version finds to the baselines:`
      : nothingAdded,
    ...added.map((entry) => `  ${entry}`),
    ...(neverBaselined.length > 0
      ? [
          "",
          `The check will fail on ${String(neverBaselined.length)} violation${neverBaselined.length === 1 ? " that is" : "s that are"} never baselined:`,
          ...neverBaselined.map((entry) => `  ${entry}`),
          "Fix them on a separate branch and merge it before this upgrade: an upgrade-only branch changes no source.",
        ]
      : []),
    "",
    "Next: review the changes and commit them on an upgrade-only branch.",
    "",
  ];
  return { exitCode: 0, stdout: lines.join("\n"), stderr: "" };
}
