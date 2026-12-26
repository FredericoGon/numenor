import { join, resolve } from "node:path";
import type { FileSystem } from "./ports.ts";
import { pathFromRoot, type ProjectLocation } from "./project-folder.ts";

/** Relative path of the check log inside a project folder. */
export const CHECK_LOG_PATH = "node_modules/.cache/numenor/check.log";

/** Relative path of the file that makes git ignore the check log's folder, as pytest and Ruff do for their caches. */
export const CHECK_LOG_GITIGNORE_PATH = "node_modules/.cache/numenor/.gitignore";

/** Path of the check log to print: relative at the repository root, absolute in a subfolder. */
export function printedCheckLogPath(location: ProjectLocation): string {
  return pathFromRoot(location) === "" ? CHECK_LOG_PATH : resolve(location.folder, CHECK_LOG_PATH);
}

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
  const gitignore = join(root, CHECK_LOG_GITIGNORE_PATH);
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

  /** Makes the log's folder ignore itself, so the log is never committed by accident. */
  function ignoreFolder(): string | undefined {
    try {
      if (!fs.exists(gitignore)) fs.writeText(gitignore, "*\n");
      return undefined;
    } catch (error) {
      available = false;
      return errorReason(error);
    }
  }

  function begin(): string | undefined {
    started = true;
    content = "";
    return ignoreFolder();
  }

  return {
    get available() {
      return available;
    },
    start() {
      if (!available || started) return undefined;
      return begin() ?? flush();
    },
    append(text) {
      if (!available) return undefined;
      if (!started) {
        const reason = begin();
        if (reason !== undefined) return reason;
      }
      content += text;
      return flush();
    },
  };
}
