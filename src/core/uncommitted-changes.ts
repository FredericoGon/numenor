import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Ports } from "./ports.ts";

export const NUMENOR_PACKAGE = "@fredericogon/numenor";

const MANIFEST = "package.json";
const LOCKFILE = "package-lock.json";

/** A manifest's text split into the kit's own entries and everything else, or undefined if unreadable. */
function splitManifest(
  text: string,
): { readonly kit: readonly unknown[]; readonly rest: Record<string, unknown> } | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
  const rest = { ...parsed } as Record<string, unknown>;
  const kit: unknown[] = [];
  // `npm install -D` also moves a package that was listed under `dependencies`
  for (const field of ["dependencies", "devDependencies"]) {
    const entries = rest[field];
    if (typeof entries !== "object" || entries === null) continue;
    const { [NUMENOR_PACKAGE]: version, ...others } = entries as Record<string, unknown>;
    if (version === undefined) continue;
    kit.push({ field, version });
    if (Object.keys(others).length > 0) rest[field] = others;
    else Reflect.deleteProperty(rest, field);
  }
  return { kit, rest };
}

/** Whether package.json differs from HEAD only in the kit's own dependency entry. */
function onlyInstallsTheKit(ports: Ports, root: string): boolean {
  const path = join(root, MANIFEST);
  const committed = ports.git.showFile(root, "HEAD", MANIFEST);
  if (committed === undefined || !ports.fs.exists(path)) return false;
  const before = splitManifest(committed);
  const after = splitManifest(ports.fs.readText(path));
  if (before === undefined || after === undefined || after.kit.length === 0) return false;
  return !isDeepStrictEqual(before.kit, after.kit) && isDeepStrictEqual(before.rest, after.rest);
}

/**
 * Why `init` or `upgrade` must not run on this working tree, or undefined when it may. Installing
 * the kit, the step before both commands, changes package.json and its lockfile; that change alone
 * is accepted. npm owns the lockfile, so its content is not compared.
 */
export function uncommittedChangesProblem(ports: Ports, root: string): string | undefined {
  if (!ports.git.hasTrackedChanges(root)) return undefined;
  if (!ports.git.hasTrackedChanges(root, [MANIFEST, LOCKFILE]) && onlyInstallsTheKit(ports, root)) {
    return undefined;
  }
  return `the working tree has uncommitted changes to tracked files; commit or stash them first (only the install of ${NUMENOR_PACKAGE} may stay uncommitted)`;
}
