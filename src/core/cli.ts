import { approveLoosening } from "./approve-loosening.ts";
import { baseline } from "./baseline.ts";
import { check } from "./check.ts";
import { init } from "./init.ts";
import { upgrade } from "./upgrade.ts";
import type { Ports } from "./ports.ts";

export interface CliResult {
  readonly exitCode: 0 | 1;
  readonly stdout: string;
  readonly stderr: string;
}

const COMMANDS: readonly { name: string; summary: string; available?: true }[] = [
  { name: "init", summary: "adopt the kit in a project", available: true },
  {
    name: "check",
    summary: "run the format, lint, type, architecture and test checks (--verbose)",
    available: true,
  },
  { name: "upgrade", summary: "move a project to the installed kit version", available: true },
  {
    name: "baseline",
    summary: "report (--report) or shrink (--shrink) the baselines",
    available: true,
  },
  {
    name: "approve-loosening",
    summary: "record a deliberate loosening (--reason)",
    available: true,
  },
];

export function usage(): string {
  const width = Math.max(...COMMANDS.map((command) => command.name.length));
  const lines = COMMANDS.map(
    (command) =>
      `  ${command.name.padEnd(width)}  ${command.summary}${command.available === true ? "" : " (not yet available)"}`,
  );
  return ["Usage: numenor <command> [options]", "", "Commands:", ...lines, ""].join("\n");
}

export function runCli(
  args: readonly string[],
  version: string,
  cwd: string,
  ports: Ports,
): CliResult {
  const [first] = args;
  if (first === "--version" || first === "-v") {
    return { exitCode: 0, stdout: `${version}\n`, stderr: "" };
  }
  if (first === "--help" || first === "-h") {
    return { exitCode: 0, stdout: usage(), stderr: "" };
  }
  if (first === "init") return init(args.slice(1), cwd, version, ports);
  if (first === "upgrade") return upgrade(args.slice(1), cwd, version, ports);
  if (first === "baseline") return baseline(args.slice(1), cwd, version, ports);
  if (first === "check") return check(args.slice(1), cwd, version, ports, usage());
  if (first === "approve-loosening") return approveLoosening(args.slice(1), cwd, ports);
  if (first !== undefined && COMMANDS.some((command) => command.name === first)) {
    return { exitCode: 1, stdout: "", stderr: `numenor ${first}: not yet available\n` };
  }
  const problem = first === undefined ? "no command given" : `unknown command: ${first}`;
  return { exitCode: 1, stdout: "", stderr: `numenor: ${problem}\n\n${usage()}` };
}
