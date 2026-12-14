import { nodeFileSystem } from "../adapters/filesystem.ts";
import { nodeGit } from "../adapters/git.ts";
import { readKit } from "../adapters/kit.ts";
import { nodeProcessRunner } from "../adapters/process-runner.ts";
import { runCli, type CliResult } from "../core/cli.ts";
import { LANGUAGES } from "../core/languages/registry.ts";
import type { Ports } from "../core/ports.ts";

export interface MainOptions {
  readonly version: string;
  readonly cwd: string;
  /** Replaces the real process runner, so tests can replay tool output. */
  readonly ports?: Partial<Ports>;
}

export function main(args: readonly string[], options: MainOptions): CliResult {
  const ports: Ports = {
    fs: nodeFileSystem,
    git: nodeGit,
    runner: nodeProcessRunner,
    kit: readKit,
    languages: LANGUAGES,
    ...options.ports,
  };
  return runCli(args, options.version, options.cwd, ports);
}
