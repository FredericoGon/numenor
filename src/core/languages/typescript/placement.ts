import { join } from "node:path";
import type { FileSystem } from "../../ports.ts";
import type { ModulePlacement } from "../language.ts";

const TS_LAYERS = ["core", "adapters", "entrypoints"];
const SOURCE_FILE = /\.(ts|tsx|mts|cts)$/;
const DECLARATION_FILE = /\.d\.(ts|mts|cts)$/;
const SKIPPED_DIRS = new Set(["node_modules", "dist"]);

/** Source files under `src/` that sit outside the three layers, sorted. */
export function findTypescriptLegacyFiles(fs: FileSystem, root: string): string[] {
  const found: string[] = [];
  function walk(rel: string): void {
    for (const entry of fs.readDirectory(join(root, rel))) {
      const path = `${rel}/${entry}`;
      if (fs.isDirectory(join(root, path))) {
        const layer = rel === "src" && TS_LAYERS.includes(entry);
        if (!layer && !SKIPPED_DIRS.has(entry) && !entry.startsWith(".")) walk(path);
      } else if (SOURCE_FILE.test(entry) && !DECLARATION_FILE.test(entry)) {
        found.push(path);
      }
    }
  }
  walk("src");
  return found.sort();
}

/** Like `checkModulePlacement`, for a TypeScript project: file paths under `src/`. */
export function checkTypescriptPlacement(
  fs: FileSystem,
  root: string,
  legacyModules: readonly string[],
): ModulePlacement {
  const present = findTypescriptLegacyFiles(fs, root);
  const presentSet = new Set(present);
  const recordedSet = new Set(legacyModules);
  return {
    unlisted: present.filter((file) => !recordedSet.has(file)),
    stale: legacyModules.filter((file) => !presentSet.has(file)),
  };
}
