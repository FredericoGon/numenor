/**
 * Regenerates test/fixtures/captured/*.json: the real output of the pinned tools on the small
 * Python projects in test/fixtures/projects/. Run it with `npm run fixtures` (needs uv and network).
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nodeProcessRunner } from "../src/adapters/process-runner.ts";
import type { ProcessRunner, RunResult } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";
import { readPackageVersion } from "../src/adapters/package-version.ts";

const here = new URL(".", import.meta.url).pathname;
const projects = join(here, "fixtures/projects");
const captured = join(here, "fixtures/captured");
const TOOL_VERSION_COMMANDS: Record<string, string[]> = {
  ruff: ["ruff", "--version"],
  basedpyright: ["basedpyright", "--version"],
  "import-linter": ["lint-imports", "--version"],
  pytest: ["pytest", "--version"],
};

function git(cwd: string, ...args: string[]): void {
  const run = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
}

function scrub(text: string, dir: string): string {
  return text.split(dir).join("<project>");
}

function toolVersions(dir: string): Record<string, string> {
  const versions: Record<string, string> = {};
  for (const [tool, command] of Object.entries(TOOL_VERSION_COMMANDS)) {
    const run = nodeProcessRunner.run("uv", ["run", "--group", "numenor", ...command], dir);
    versions[tool] = scrub(run.stdout.trim() || run.stderr.trim(), dir);
  }
  return versions;
}

function capture(name: string, version: string): void {
  const dir = mkdtempSync(join(tmpdir(), "numenor-fixture-"));
  try {
    cpSync(join(projects, name), dir, { recursive: true });
    git(dir, "init", "-q", "-b", "main");
    git(dir, "config", "user.email", "fixtures@example.com");
    git(dir, "config", "user.name", "fixtures");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "start");
    const init = main(["init", "--python", "--pattern", "hexagonal", "--package", "myapp"], {
      version,
      cwd: dir,
    });
    if (init.exitCode !== 0) throw new Error(`init failed on ${name}: ${init.stderr}`);

    const steps: { command: string; exitCode: number | null; stdout: string; stderr: string }[] =
      [];
    const recording: ProcessRunner = {
      run(command, args, cwd): RunResult {
        const run = nodeProcessRunner.run(command, args, cwd);
        steps.push({
          command: [command, ...args].join(" "),
          exitCode: run.exitCode,
          stdout: scrub(run.stdout, dir),
          stderr: scrub(run.stderr, dir),
        });
        return run;
      },
    };
    main(["check"], { version, cwd: dir, ports: { runner: recording } });

    mkdirSync(captured, { recursive: true });
    const record = { project: name, kitVersion: version, tools: toolVersions(dir), steps };
    writeFileSync(join(captured, `${name}.json`), `${JSON.stringify(record, null, 2)}\n`);
    console.log(`captured ${name}: ${String(steps.length)} commands`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const version = readPackageVersion();
for (const name of readdirSync(projects)) capture(name, version);
