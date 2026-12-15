import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import type { FileSystem } from "../core/ports.ts";

export const nodeFileSystem: FileSystem = {
  exists: (path) => existsSync(path),
  isDirectory: (path) => existsSync(path) && statSync(path).isDirectory(),
  readDirectory: (path) =>
    existsSync(path) && statSync(path).isDirectory() ? readdirSync(path) : [],
  readText: (path) => readFileSync(path, "utf8"),
  writeText(path, text) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  },
  realPath(path) {
    try {
      return realpathSync(path);
    } catch {
      return path;
    }
  },
  remove: (path) => {
    rmSync(path, { force: true });
  },
  copyToTempDir(src, exclude = [], subfolder = "") {
    const dest = mkdtempSync(join(tmpdir(), "numenor-copy-"));
    const excluded = new Set(exclude);
    try {
      cpSync(src, join(dest, subfolder), {
        recursive: true,
        verbatimSymlinks: true,
        filter: (source) => {
          const rel = relative(src, source).replaceAll("\\", "/");
          if (rel === "") return true;
          const top = rel.split("/")[0] ?? "";
          return !excluded.has(top);
        },
      });
    } catch (error) {
      rmSync(dest, { recursive: true, force: true });
      throw error;
    }
    return dest;
  },
  removeDirectory: (path) => {
    rmSync(path, { recursive: true, force: true });
  },
};
