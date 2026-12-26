import { dirname, relative, resolve } from "node:path";
import type { InitResult } from "./init-support.ts";
import type { Ports } from "./ports.ts";
import type { ProjectLocation } from "./project-folder.ts";

/** What `init` has written so far, and the commands that put the project back. */
export interface UndoRecorder {
  /** The ports to use for `init`: writes through them are recorded. */
  readonly ports: Ports;
  /** The unwrapped ports, for writes that do not belong to `init` (such as the check log). */
  readonly unwrapped: Ports;
  /** Records a file a tool (not `init` itself) is about to write. */
  note(path: string): void;
  /** Every file written so far, as absolute paths. */
  written(): readonly string[];
  /** The undo commands, or an empty string when nothing was written. */
  commands(): string;
}

function shellQuote(path: string): string {
  return /^[\w@%+=:,./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;
}

/**
 * Wraps the file system so every file `init` writes is remembered, as an edited tracked file
 * (`git restore`) or as a new file or the topmost new folder holding it (`rm -r`). `init` refuses
 * on uncommitted changes, so those commands return the project to its last commit.
 */
export function recordWrites(ports: Ports, location: ProjectLocation): UndoRecorder {
  const restore = new Set<string>();
  const remove = new Set<string>();
  const written = new Set<string>();
  const note = (path: string): void => {
    const absolute = resolve(location.folder, path);
    written.add(absolute);
    const alreadyRecorded = restore.has(absolute) || [...remove].some((r) => isWithin(r, absolute));
    if (alreadyRecorded) return;
    if (ports.fs.exists(absolute)) {
      const fromRoot = relative(location.repoRoot, absolute).split("\\").join("/");
      if (ports.git.showFile(location.repoRoot, "HEAD", fromRoot) !== undefined) {
        restore.add(absolute);
      }
      return;
    }
    let top = absolute;
    for (let parent = dirname(top); !ports.fs.exists(parent); parent = dirname(parent))
      top = parent;
    for (const kept of remove) if (isWithin(top, kept)) remove.delete(kept);
    remove.add(top);
  };
  const recording: Ports = {
    ...ports,
    fs: {
      ...ports.fs,
      writeText(path, text) {
        note(path);
        ports.fs.writeText(path, text);
      },
    },
  };
  const show = (absolute: string): string =>
    shellQuote(relative(location.folder, absolute).split("\\").join("/"));
  return {
    ports: recording,
    unwrapped: ports,
    note,
    written: () => [...written],
    commands() {
      const lines: string[] = [];
      if (restore.size > 0) lines.push(`  git restore -- ${[...restore].map(show).join(" ")}`);
      const gone = [...remove].filter((path) => ports.fs.exists(path));
      if (gone.length > 0) lines.push(`  rm -r -- ${gone.map(show).join(" ")}`);
      if (lines.length === 0) return "";
      return `To undo this, run these in the folder you ran init in:\n${lines.join("\n")}\n`;
    },
  };
}

function isWithin(folder: string, path: string): boolean {
  const rel = relative(folder, path);
  return rel === "" || (!rel.startsWith("..") && !rel.startsWith("/"));
}

/** The result of an `init` that stopped with a reason, with the undo commands when files were written. */
export function refusedResult(message: string, undo: UndoRecorder | undefined): InitResult {
  const commands = undo?.commands() ?? "";
  const tail = commands === "" ? "" : `\n${commands}`;
  return { exitCode: 1, stdout: "", stderr: `numenor init: ${message}\n${tail}` };
}
