import { join } from "node:path";
import type { FileSystem } from "./ports.ts";

/** Relative path of the check log inside a project folder. */
export const CHECK_LOG_PATH = "node_modules/.cache/numenor/check.log";

export interface CheckLog {
  /** Replaces any previous log when the first step starts. */
  start(): void;
  /** Appends text to the log and flushes it to disk. */
  append(text: string): void;
}

export function createCheckLog(fs: FileSystem, root: string): CheckLog {
  const path = join(root, CHECK_LOG_PATH);
  let content = "";
  let started = false;
  return {
    start() {
      if (started) return;
      started = true;
      content = "";
      fs.writeText(path, content);
    },
    append(text) {
      if (!started) {
        started = true;
        content = "";
      }
      content += text;
      fs.writeText(path, content);
    },
  };
}
