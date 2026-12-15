import { join } from "node:path";
import type { FileSystem } from "../../ports.ts";
import type { ModulePlacement } from "../language.ts";
import { javaPackagePath, type JavaSettings } from "./settings.ts";

export const JAVA_LAYERS = ["core", "adapters", "entrypoints"] as const;

/** Production `.java` files under `src/main/java/` that sit outside the three layers, sorted. */
export function findJavaLegacyFiles(fs: FileSystem, root: string, basePackage: string): string[] {
  const baseDir = `src/main/java/${javaPackagePath(basePackage)}`;
  const layerDirs = new Set(JAVA_LAYERS.map((layer) => `${baseDir}/${layer}`));
  const found: string[] = [];

  function walk(rel: string): void {
    for (const entry of fs.readDirectory(join(root, rel))) {
      const path = `${rel}/${entry}`;
      if (fs.isDirectory(join(root, path))) {
        if (!layerDirs.has(path) && !entry.startsWith(".")) walk(path);
      } else if (entry.endsWith(".java")) {
        found.push(path);
      }
    }
  }

  walk("src/main/java");
  return found.sort();
}

/** Module placement for a Java project: `.java` source paths under `src/main/java/`. */
export function checkJavaPlacement(
  fs: FileSystem,
  root: string,
  settings: JavaSettings,
): ModulePlacement {
  const present = findJavaLegacyFiles(fs, root, settings.package);
  const presentSet = new Set(present);
  const recordedSet = new Set(settings.legacyModules);
  return {
    unlisted: present.filter((file) => !recordedSet.has(file)),
    stale: settings.legacyModules.filter((file) => !presentSet.has(file)),
  };
}
