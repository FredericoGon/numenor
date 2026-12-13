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
}

export interface Git {
  /** The root of the repository that holds `cwd`, or undefined outside a repository. */
  topLevel(cwd: string): string | undefined;
  /** Whether tracked files under `root` (the project folder) have uncommitted changes. */
  hasTrackedChanges(root: string): boolean;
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

/** The kit's Python presets, as shipped in `kit/python/`. */
export interface PythonKit {
  readonly ruffToml: string;
  readonly basedpyrightToml: string;
  /** Tool name to exact version. */
  readonly versions: Readonly<Record<string, string>>;
  /** Page path under `.numenor/pages/` (for example `architecture/hexagonal.md`) to content. */
  readonly pages: Readonly<Record<string, string>>;
  /** The "Coding standards" section added to `CLAUDE.md` or `AGENTS.md`. */
  readonly guidanceSection: string;
  /** The link block at the top of `docs/coding-standards.md`. */
  readonly standardsLinkBlock: string;
}

/** The kit's TypeScript presets, as shipped in `kit/typescript/`. */
export interface TypescriptKit {
  readonly eslintConfig: string;
  readonly tsconfig: string;
  readonly prettierConfig: string;
  /** Page path under `.numenor/pages/` to content. */
  readonly pages: Readonly<Record<string, string>>;
  /** The "Coding standards" section added to `CLAUDE.md` or `AGENTS.md`. */
  readonly guidanceSection: string;
  /** The link block at the top of `docs/coding-standards.md`. */
  readonly standardsLinkBlock: string;
  /** npm package name to exact version. */
  readonly versions: Readonly<Record<string, string>>;
}

export interface Ports {
  readonly fs: FileSystem;
  readonly git: Git;
  readonly runner: ProcessRunner;
  readonly pythonKit: () => PythonKit;
  readonly typescriptKit: () => TypescriptKit;
}
