import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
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
};
