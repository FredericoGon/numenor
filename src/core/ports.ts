import type { LanguageRegistry } from "./languages/language.ts";

export interface FileSystem {
  exists(path: string): boolean;
  isDirectory(path: string): boolean;
  /** Names of the direct entries in `path`, or empty when it is not a directory. */
  readDirectory(path: string): readonly string[];
  readText(path: string): string;
  /** Writes the file, creating missing parent folders. */
  writeText(path: string, text: string): void;
  /** The path with every symlink followed, or `path` itself when it does not exist. */
  realPath(path: string): string;
  /** Deletes the file; no error when it does not exist. */
  remove(path: string): void;
  /**
   * Copies `src` into a fresh temporary directory, or into `subfolder` of it, skipping top-level
   * entries named in `exclude`. Returns the temporary directory.
   */
  copyToTempDir(src: string, exclude?: readonly string[], subfolder?: string): string;
  /** Recursively deletes a directory; no error when it does not exist. */
  removeDirectory(path: string): void;
}

export interface Git {
  /** The root of the repository that holds `cwd`, or undefined outside a repository. */
  topLevel(cwd: string): string | undefined;
  /** Whether tracked files under `root` (the project folder) have uncommitted changes, other than those in `except` (paths relative to `root`). */
  hasTrackedChanges(root: string, except?: readonly string[]): boolean;
  /** The checked-out branch name, or undefined when HEAD is detached or unborn. */
  currentBranch(root: string): string | undefined;
  /** The commit SHA for `rev`, or undefined when `rev` does not resolve to a commit. */
  resolveCommit(root: string, rev: string): string | undefined;
  /** The merge-base commit SHA of `a` and `b`, or undefined when they share no history. */
  mergeBase(root: string, a: string, b: string): string | undefined;
  /** The UTF-8 text of `path` (relative to `root`, the project folder) at `rev`, or undefined when absent. */
  showFile(root: string, rev: string, path: string): string | undefined;
  /** Paths (relative to `root`) that differ from `rev` in the working tree, untracked files included. */
  changedFiles(root: string, rev: string): readonly string[];
  /** Initializes a throwaway git repository in `dir` and commits all its files, ignored ones included, with a local identity. */
  initSnapshot(dir: string): boolean;
  /** The `paths` (relative to `root`, the project folder, possibly `../x`) that git ignores and does not track. */
  ignoredFiles(root: string, paths: readonly string[]): readonly string[];
  /** Tracked paths (relative to `dir`) that differ from HEAD, or undefined when git fails. */
  modifiedFiles(dir: string): readonly string[] | undefined;
}

export interface RunResult {
  /** null when the command could not be started (for example, it is not installed). */
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface ProcessRunner {
  run(command: string, args: readonly string[], cwd: string): RunResult;
}

export interface Output {
  /** Whether standard output is a terminal (shows a transient `running` line per step). */
  readonly isTerminal: boolean;
  /** Writes `text` synchronously to standard output. */
  write(text: string): void;
  /** Writes `text` synchronously to standard error. */
  writeError(text: string): void;
}

export interface Clock {
  /** Current time in milliseconds. */
  now(): number;
}

/** What every language's kit holds; a language narrows it to its own presets. */
export interface Kit {
  /** Page path under `.numenor/pages/` (for example `architecture/hexagonal.md`) to content. */
  readonly pages: Readonly<Record<string, string>>;
  /** The "Coding standards" section added to `CLAUDE.md` or `AGENTS.md`. */
  readonly guidanceSection: string;
  /** The link block at the top of `docs/coding-standards.md`. */
  readonly standardsLinkBlock: string;
  /** Tool name to exact version. */
  readonly versions: Readonly<Record<string, string>>;
}

export interface Ports {
  readonly fs: FileSystem;
  readonly git: Git;
  readonly runner: ProcessRunner;
  readonly output: Output;
  readonly clock: Clock;
  /** The kit's presets for the language with this registry key, as shipped in `kit/<language>/`. */
  readonly kit: (language: string) => Kit;
  /** The languages the kit supports, by `settings.language`. */
  readonly languages: LanguageRegistry;
}
