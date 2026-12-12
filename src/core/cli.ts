export interface CliResult {
  readonly exitCode: 0 | 1;
  readonly stdout: string;
  readonly stderr: string;
}

const COMMANDS: readonly { name: string; summary: string }[] = [
  { name: "init", summary: "adopt the kit in a project" },
  { name: "check", summary: "run the format, lint, type, architecture and test checks" },
  { name: "upgrade", summary: "move a project to the installed kit version" },
  { name: "baseline", summary: "report (--report) or shrink (--shrink) the baselines" },
  { name: "approve-loosening", summary: "record a deliberate loosening (--reason)" },
];

export function usage(): string {
  const width = Math.max(...COMMANDS.map((command) => command.name.length));
  const lines = COMMANDS.map(
    (command) => `  ${command.name.padEnd(width)}  ${command.summary} (not yet available)`,
  );
  return ["Usage: numenor <command> [options]", "", "Commands:", ...lines, ""].join("\n");
}

export function runCli(args: readonly string[], version: string): CliResult {
  const [first] = args;
  if (first === "--version" || first === "-v") {
    return { exitCode: 0, stdout: `${version}\n`, stderr: "" };
  }
  if (first === "--help" || first === "-h") {
    return { exitCode: 0, stdout: usage(), stderr: "" };
  }
  if (first !== undefined && COMMANDS.some((command) => command.name === first)) {
    return { exitCode: 1, stdout: "", stderr: `numenor ${first}: not yet available\n` };
  }
  const problem = first === undefined ? "no command given" : `unknown command: ${first}`;
  return { exitCode: 1, stdout: "", stderr: `numenor: ${problem}\n\n${usage()}` };
}
