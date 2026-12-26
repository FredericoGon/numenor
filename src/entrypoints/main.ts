import { systemClock } from "../adapters/clock.ts";
import { nodeFileSystem } from "../adapters/filesystem.ts";
import { nodeGit } from "../adapters/git.ts";
import { readKit } from "../adapters/kit.ts";
import { nodeProcessRunner } from "../adapters/process-runner.ts";
import { runCli, type CliResult } from "../core/cli.ts";
import { LANGUAGES } from "../core/languages/registry.ts";
import type { Output, Ports } from "../core/ports.ts";

export interface MainOptions {
  readonly version: string;
  readonly cwd: string;
  /** Replaces real ports (for example the process runner, output or clock) in tests. */
  readonly ports?: Partial<Ports>;
}

export function main(args: readonly string[], options: MainOptions): CliResult {
  let streamed = "";
  let streamedError = "";
  const bufferedOutput: Output = {
    isTerminal: false,
    write(text) {
      streamed += text;
    },
    writeError(text) {
      streamedError += text;
    },
  };
  const ports: Ports = {
    fs: nodeFileSystem,
    git: nodeGit,
    runner: nodeProcessRunner,
    output: bufferedOutput,
    clock: systemClock,
    kit: readKit,
    languages: LANGUAGES,
    ...options.ports,
  };
  const result = runCli(args, options.version, options.cwd, ports);
  if (streamed === "" && streamedError === "") return result;
  return {
    ...result,
    stdout: `${streamed}${result.stdout}`,
    stderr: `${streamedError}${result.stderr}`,
  };
}
