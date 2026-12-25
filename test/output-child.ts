/**
 * A small process that writes through the real output adapter, for the tests in
 * `check-output.test.ts` that pipe its standard output into a slow or vanishing reader.
 *
 * - `flood <lines>`: makes standard output non-blocking (by touching `process.stdout`, as Node
 *   does for a pipe), writes `<lines>` numbered lines and reports `done` on standard error.
 * - `check <dir> <version> <captured.json>`: runs `numenor check` in `<dir>` with tool output
 *   replayed from `<captured.json>`, where `ruff format --check` fails with about 100 KB of
 *   output, and reports `exit <code>` on standard error.
 */
import { readFileSync } from "node:fs";
import { nodeOutput } from "../src/adapters/output.ts";
import type { ProcessRunner } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";

interface CapturedStep {
  readonly command: string;
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function floodLine(index: number): string {
  return `${String(index)} ${"x".repeat(99)}\n`;
}

const BIG_OUTPUT = Array.from({ length: 50 }, (_, i) => `${String(i)} ${"y".repeat(2000)}\n`).join(
  "",
);

function replay(steps: readonly CapturedStep[]): ProcessRunner {
  return {
    run(command, args, cwd) {
      const line = [command, ...args].join(" ");
      if (line.endsWith("ruff format --check")) {
        return { exitCode: 1, stdout: BIG_OUTPUT, stderr: "" };
      }
      const found = steps.find((candidate) => candidate.command === line);
      if (found !== undefined) {
        return {
          exitCode: found.exitCode,
          stdout: found.stdout.replaceAll("<project>", cwd),
          stderr: found.stderr.replaceAll("<project>", cwd),
        };
      }
      if (args[0] === "python") return { exitCode: 0, stdout: "3.13.1\n", stderr: "" };
      return { exitCode: 0, stdout: "", stderr: "" };
    },
  };
}

const [mode, ...rest] = process.argv.slice(2);
if (mode === "flood") {
  // Opening `process.stdout` makes a pipe on fd 1 non-blocking.
  process.stdout.setDefaultEncoding("utf8");
  const lines = Number(rest[0]);
  for (let index = 0; index < lines; index++) nodeOutput.write(floodLine(index));
  process.stderr.write("done\n");
} else if (mode === "check") {
  const [dir = "", version = "", captured = ""] = rest;
  const record = JSON.parse(readFileSync(captured, "utf8")) as {
    readonly steps: readonly CapturedStep[];
  };
  const result = main(["check"], {
    version,
    cwd: dir,
    ports: { runner: replay(record.steps), output: nodeOutput, clock: { now: () => 0 } },
  });
  if (result.stdout !== "") nodeOutput.write(result.stdout);
  process.stderr.write(`${result.stderr}exit ${String(result.exitCode)}\n`);
  process.exitCode = result.exitCode;
} else {
  process.stderr.write(`unknown mode: ${String(mode)}\n`);
  process.exitCode = 2;
}
