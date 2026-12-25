/**
 * Regenerates test/fixtures/captured/*.json: the real output of the pinned tools on the small
 * Python projects in test/fixtures/projects/. Run it with `npm run fixtures` (needs uv and network).
 */
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nodeProcessRunner } from "../src/adapters/process-runner.ts";
import type { ProcessRunner, RunResult } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";
import { readPackageVersion } from "../src/adapters/package-version.ts";

const here = new URL(".", import.meta.url).pathname;
const projects = join(here, "fixtures/projects");
const overlays = join(here, "fixtures/overlays");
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

interface Step {
  command: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

function recorder(into: Step[], dir: string): ProcessRunner {
  return {
    run(command, args, cwd): RunResult {
      const run = nodeProcessRunner.run(command, args, cwd);
      into.push({
        command: [command, ...args].join(" "),
        exitCode: run.exitCode,
        stdout: scrub(run.stdout, dir),
        stderr: scrub(run.stderr, dir),
      });
      return run;
    },
  };
}

const REMOVED_MANIFEST = "_removed.json";

function applyOverlay(overlayDir: string, targetDir: string): boolean {
  let hasRemovals = false;
  for (const entry of readdirSync(overlayDir)) {
    if (entry === REMOVED_MANIFEST) continue;
    cpSync(join(overlayDir, entry), join(targetDir, entry), { recursive: true });
  }
  const manifestPath = join(overlayDir, REMOVED_MANIFEST);
  if (existsSync(manifestPath)) {
    const paths = JSON.parse(readFileSync(manifestPath, "utf8")) as string[];
    for (const rel of paths) rmSync(join(targetDir, rel), { recursive: true, force: true });
    hasRemovals = paths.length > 0;
  }
  return hasRemovals;
}

/**
 * Adopts a copy of the project, then (for an overlay) copies the overlay's files over it, and
 * records the commands `init` and `check` ran. The record is named `<project>` or
 * `<project>.<overlay>`.
 */
function capture(name: string, overlay: string | undefined, version: string): void {
  const dir = mkdtempSync(join(tmpdir(), "numenor-fixture-"));
  try {
    cpSync(join(projects, name), dir, { recursive: true });
    git(dir, "init", "-q", "-b", "main");
    git(dir, "config", "user.email", "fixtures@example.com");
    git(dir, "config", "user.name", "fixtures");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "start");
    const initSteps: Step[] = [];
    const init = main(["init", "--python", "--pattern", "hexagonal", "--package", "myapp"], {
      version,
      cwd: dir,
      ports: { runner: recorder(initSteps, dir) },
    });
    if (init.exitCode !== 0) throw new Error(`init failed on ${name}: ${init.stderr}`);
    const typeBaselinePath = join(dir, ".basedpyright/baseline.json");
    const typeBaseline = existsSync(typeBaselinePath)
      ? readFileSync(typeBaselinePath, "utf8")
      : undefined;
    const hasRemovals = overlay !== undefined && applyOverlay(join(overlays, name, overlay), dir);

    const steps: Step[] = [];
    main(["check"], { version, cwd: dir, ports: { runner: recorder(steps, dir) } });

    let shrinkSteps: Step[] | undefined;
    let afterShrinkSteps: Step[] | undefined;
    if (overlay !== undefined && hasRemovals) {
      shrinkSteps = [];
      const shrink = main(["baseline", "--shrink"], {
        version,
        cwd: dir,
        ports: { runner: recorder(shrinkSteps, dir) },
      });
      if (shrink.exitCode !== 0) {
        throw new Error(`baseline --shrink failed on ${name}.${overlay}: ${shrink.stderr}`);
      }
      afterShrinkSteps = [];
      main(["check"], { version, cwd: dir, ports: { runner: recorder(afterShrinkSteps, dir) } });
    }

    const label = overlay === undefined ? name : `${name}.${overlay}`;
    mkdirSync(captured, { recursive: true });
    const record = {
      project: label,
      kitVersion: version,
      tools: toolVersions(dir),
      typeBaseline,
      initSteps,
      steps,
      ...(shrinkSteps === undefined ? {} : { shrinkSteps }),
      ...(afterShrinkSteps === undefined ? {} : { afterShrinkSteps }),
    };
    writeFileSync(join(captured, `${label}.json`), `${JSON.stringify(record, null, 2)}\n`);
    console.log(`captured ${label}: ${String(steps.length)} check commands`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const version = readPackageVersion();
// `npm run fixtures -- <project> ...` regenerates only those projects (and their variants).
const only = process.argv.slice(2);
for (const name of readdirSync(projects).filter((n) => only.length === 0 || only.includes(n))) {
  console.log(`capturing ${name}...`);
  capture(name, undefined, version);
  const variants = join(overlays, name);
  if (existsSync(variants))
    for (const overlay of readdirSync(variants)) capture(name, overlay, version);
}
