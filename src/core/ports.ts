export interface FileSystem {
  exists(path: string): boolean;
  isDirectory(path: string): boolean;
  /** Names of the direct entries in `path`, or empty when it is not a directory. */
  readDirectory(path: string): readonly string[];
  readText(path: string): string;
  /** Writes the file, creating missing parent folders. */
  writeText(path: string, text: string): void;
  /** Deletes the file; no error when it does not exist. */
  remove(path: string): void;
}

export interface Git {
  /** The root of the repository that holds `cwd`, or undefined outside a repository. */
  topLevel(cwd: string): string | undefined;
  hasTrackedChanges(root: string): boolean;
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
}

export interface Ports {
  readonly fs: FileSystem;
  readonly git: Git;
  readonly runner: ProcessRunner;
  readonly pythonKit: () => PythonKit;
}
