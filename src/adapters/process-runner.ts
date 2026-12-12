import { spawnSync } from "node:child_process";
import type { ProcessRunner } from "../core/ports.ts";

export const nodeProcessRunner: ProcessRunner = {
  run(command, args, cwd) {
    const run = spawnSync(command, [...args], {
      cwd,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    });
    return { exitCode: run.error ? null : run.status, stdout: run.stdout, stderr: run.stderr };
  },
};
