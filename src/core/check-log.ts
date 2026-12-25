import { join } from "node:path";
import type { FileSystem } from "./ports.ts";

/** Relative path of the check log inside a project folder. */
export const CHECK_LOG_PATH = "node_modules/.cache/numenor/check.log";

function errorReason(error: unknown): string {
  if (error instanceof Error && error.message !== "") return error.message;
  return String(error);
}

export interface CheckLog {
  /** False once creating or writing the log has failed. */
  readonly available: boolean;
  /** Replaces any previous log when the first step starts. Returns the reason only when writing first fails. */
  start(): string | undefined;
  /** Appends text to the log and flushes it to disk. Returns the reason only when writing first fails. */
  append(text: string): string | undefined;
}

export function createCheckLog(fs: FileSystem, root: string): CheckLog {
  const path = join(root, CHECK_LOG_PATH);
  let content = "";
  let started = false;
  let available = true;

  function flush(): string | undefined {
    try {
      fs.writeText(path, content);
      return undefined;
    } catch (error) {
      available = false;
      return errorReason(error);
    }
  }

  return {
    get available() {
      return available;
    },
    start() {
      if (!available || started) return undefined;
      started = true;
      content = "";
      return flush();
    },
    append(text) {
      if (!available) return undefined;
      if (!started) {
        started = true;
        content = "";
      }
      content += text;
      return flush();
    },
  };
}
