import { dirname, join, relative } from "node:path";
import type { Ports } from "./ports.ts";

export interface ProjectLocation {
  /** The repository's top-level folder. */
  readonly repoRoot: string;
  /** The project folder: where `numenor.json` is, or where the command ran. */
  readonly folder: string;
}

/** The folder a command ran in, as the project folder, with symlinks resolved like `git` does. */
export function initFolder(ports: Ports, cwd: string): ProjectLocation | undefined {
  const repoRoot = ports.git.topLevel(cwd);
  if (repoRoot === undefined) return undefined;
  const real = ports.fs.realPath(cwd);
  return { repoRoot, folder: isInside(repoRoot, real) ? real : repoRoot };
}

/** The nearest folder from `cwd` up to the repository root that holds `numenor.json`, else `cwd` itself. */
export function findProject(ports: Ports, cwd: string): ProjectLocation | undefined {
  const start = initFolder(ports, cwd);
  if (start === undefined) return undefined;
  let folder = start.folder;
  for (;;) {
    if (ports.fs.exists(join(folder, "numenor.json"))) return { repoRoot: start.repoRoot, folder };
    if (folder === start.repoRoot) return start;
    const parent = dirname(folder);
    if (parent === folder) return start;
    folder = parent;
  }
}

function isInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return !rel.startsWith("..") && !rel.startsWith("/");
}

/** The folder's path from the repository root, with forward slashes; empty at the root. */
export function pathFromRoot(location: ProjectLocation): string {
  return relative(location.repoRoot, location.folder).split("\\").join("/");
}
