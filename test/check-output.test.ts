import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { nodeFileSystem } from "../src/adapters/filesystem.ts";
import type { Clock, FileSystem, Output, ProcessRunner, RunResult } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";

const here = new URL(".", import.meta.url).pathname;
const LOG_REL = "node_modules/.cache/numenor/check.log";
const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface CapturedStep {
  readonly command: string;
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

interface CapturedPython {
  readonly kitVersion: string;
  readonly typeBaseline?: string;
  readonly initSteps: readonly CapturedStep[];
  readonly steps: readonly CapturedStep[];
}

function capturedPython(project: string): CapturedPython {
  return JSON.parse(
    readFileSync(join(here, `fixtures/captured/${project}.json`), "utf8"),
  ) as CapturedPython;
}

function sh(cwd: string, command: string, ...args: string[]): void {
  const run = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`${command} ${args.join(" ")}: ${run.stderr}`);
}

function writeFiles(dir: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
}

function replayPython(
  steps: readonly CapturedStep[],
  typeBaseline?: string,
  hooks?: {
    readonly onRun?: (commandLine: string) => void;
    readonly override?: (commandLine: string, base: RunResult) => RunResult;
  },
): ProcessRunner {
  return {
    run(command, args, cwd) {
      const line = [command, ...args].join(" ");
      hooks?.onRun?.(line);
      const found = steps.find((candidate) => candidate.command === line);
      let result: RunResult;
      if (found !== undefined) {
        if (args.includes("--writebaseline") && typeBaseline !== undefined) {
          mkdirSync(join(cwd, ".basedpyright"), { recursive: true });
          writeFileSync(join(cwd, ".basedpyright/baseline.json"), typeBaseline);
        }
        result = {
          exitCode: found.exitCode,
          stdout: found.stdout.replaceAll("<project>", cwd),
          stderr: found.stderr.replaceAll("<project>", cwd),
        };
      } else if (args[0] === "python") {
        result = { exitCode: 0, stdout: "3.13.1\n", stderr: "" };
      } else {
        result = { exitCode: 0, stdout: "", stderr: "" };
      }
      return hooks?.override?.(line, result) ?? result;
    },
  };
}

function adoptedPython(project: string, variant?: string) {
  const record = capturedPython(project);
  const dir = mkdtempSync(join(tmpdir(), "numenor-check-output-"));
  temps.push(dir);
  cpSync(join(here, "fixtures/projects", project), dir, { recursive: true });
  sh(dir, "git", "init", "-q", "-b", "main");
  sh(dir, "git", "config", "user.email", "t@example.com");
  sh(dir, "git", "config", "user.name", "t");
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "-m", "start");
  const init = main(["init", "--python", "--pattern", "hexagonal", "--package", "myapp"], {
    version: record.kitVersion,
    cwd: dir,
    ports: { runner: replayPython(record.initSteps, record.typeBaseline) },
  });
  expect(init.exitCode).toBe(0);
  if (variant === undefined) return { dir, record };
  const changed = capturedPython(`${project}.${variant}`);
  const overlayDir = join(here, "fixtures/overlays", project, variant);
  for (const entry of readdirSync(overlayDir)) {
    if (entry === "_removed.json") continue;
    cpSync(join(overlayDir, entry), join(dir, entry), { recursive: true });
  }
  return { dir, record: changed };
}

function bufferOutput(isTerminal = false): {
  readonly output: Output;
  readonly text: () => string;
  readonly stderr: () => string;
} {
  let content = "";
  let errorContent = "";
  return {
    output: {
      isTerminal,
      write(chunk) {
        content += chunk;
      },
      writeError(chunk) {
        errorContent += chunk;
      },
    },
    text: () => content,
    stderr: () => errorContent,
  };
}

describe("check step lines, timing and check log", () => {
  it("prints exact step lines, times (seconds and minutes), summary and log path on a passing check", () => {
    const { dir, record } = adoptedPython("legacy");
    let now = 0;
    const clock: Clock = { now: () => now };
    const seen = new Set<string>();
    const durations: Record<string, number> = {
      "ruff format --check": 7200,
      "ruff check": 59900,
      basedpyright: 60000,
      "lint-imports": 144000,
      pytest: 500,
    };
    const runner = replayPython(record.steps, undefined, {
      onRun(line) {
        for (const [needle, ms] of Object.entries(durations)) {
          if (line.includes(needle)) {
            now += seen.has(needle) ? 500 : ms;
            seen.add(needle);
            return;
          }
        }
      },
    });
    const out = bufferOutput();

    const result = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner, output: out.output, clock },
    });

    expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" });
    expect(out.text()).toBe(
      [
        "passed   .numenor/ is up to date (0.0 s)",
        "passed   ruff format --check (7.2 s)",
        "passed   ruff check (59.9 s)",
        "passed   basedpyright (1 min 0 s)",
        "passed   lint-imports (2 min 24 s)",
        "passed   pytest (0.5 s)",
        "passed   lint baseline has no stale entries (0.5 s)",
        "passed   format baseline has no stale entries (0.5 s)",
        "passed   type baseline has no stale entries (0.5 s)",
        "passed   module placement (0.0 s)",
        'skipped  loosening guard (on base branch "main")',
        "",
        "Finished in 4 min 33 s.",
        "All 10 steps passed, 1 skipped.",
        `Full output: ${LOG_REL}`,
        "",
      ].join("\n"),
    );

    const log = readFileSync(join(dir, LOG_REL), "utf8");
    for (const step of record.steps) {
      expect(log).toContain(`$ ${step.command}`);
      if (step.stdout !== "") expect(log).toContain(step.stdout.replaceAll("<project>", dir));
    }
    // Each baseline tool run appears under its own baseline step in the log.
    const [lintBaseCmd, formatBaseCmd, typeBaseCmd] = record.steps
      .slice(5)
      .map((step) => `$ ${step.command}`);
    const pytestEntry = log.indexOf("passed   pytest (0.5 s)");
    const lintBaseEntry = log.indexOf("passed   lint baseline has no stale entries (0.5 s)");
    const formatBaseEntry = log.indexOf("passed   format baseline has no stale entries (0.5 s)");
    const typeBaseEntry = log.indexOf("passed   type baseline has no stale entries (0.5 s)");
    expect(log.indexOf(lintBaseCmd ?? "")).toBeGreaterThan(pytestEntry);
    expect(log.indexOf(lintBaseCmd ?? "")).toBeLessThan(lintBaseEntry);
    expect(log.indexOf(formatBaseCmd ?? "")).toBeGreaterThan(lintBaseEntry);
    expect(log.indexOf(formatBaseCmd ?? "")).toBeLessThan(formatBaseEntry);
    expect(log.indexOf(typeBaseCmd ?? "")).toBeGreaterThan(formatBaseEntry);
    expect(log.indexOf(typeBaseCmd ?? "")).toBeLessThan(typeBaseEntry);
    expect(log).toContain("passed   .numenor/ is up to date (0.0 s)");
    expect(log).toContain("passed   lint-imports (2 min 24 s)");
    expect(log).toContain('skipped  loosening guard (on base branch "main") (0.0 s)');
    expect(log).toContain("Finished in 4 min 33 s.");
    expect(log).toContain("All 10 steps passed, 1 skipped.");
  });

  it("times every step including non-tool steps and records times for skipped steps in the log", () => {
    const { dir, record } = adoptedPython("clean");
    let now = 0;
    const clock: Clock = { now: () => (now += 100) };
    const out = bufferOutput();

    const result = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner: replayPython(record.steps), output: out.output, clock },
    });

    expect(result.exitCode).toBe(0);
    const lines = out.text().split("\n");
    expect(lines).toContain("passed   .numenor/ is up to date (0.1 s)");
    expect(lines).toContain("passed   lint baseline has no stale entries (0.1 s)");
    expect(lines).toContain("passed   format baseline has no stale entries (0.1 s)");
    expect(lines).toContain("passed   type baseline has no stale entries (0.1 s)");
    expect(lines).toContain("passed   module placement (0.1 s)");
    expect(lines).toContain('skipped  loosening guard (on base branch "main")');

    const log = readFileSync(join(dir, LOG_REL), "utf8");
    expect(log).toContain('skipped  loosening guard (on base branch "main") (0.1 s)');
  });

  it("writes each step line to the output port before the next tool starts", () => {
    const { dir, record } = adoptedPython("legacy");
    const out = bufferOutput();
    const seenBeforeTool = new Map<string, string>();
    const runner = replayPython(record.steps, undefined, {
      onRun(line) {
        if (!seenBeforeTool.has(line)) seenBeforeTool.set(line, out.text());
      },
    });

    const result = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner, output: out.output, clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(0);
    const [
      formatCmd,
      lintCmd,
      typesCmd,
      archCmd,
      testCmd,
      lintBaseCmd,
      formatBaseCmd,
      typeBaseCmd,
    ] = record.steps.map((s) => s.command);
    expect(seenBeforeTool.get(formatCmd ?? "")).toBe("passed   .numenor/ is up to date (0.0 s)\n");
    expect(seenBeforeTool.get(lintCmd ?? "")).toContain("passed   ruff format --check (0.0 s)\n");
    expect(seenBeforeTool.get(lintCmd ?? "")).not.toContain("ruff check");
    expect(seenBeforeTool.get(typesCmd ?? "")).toContain("passed   ruff check (0.0 s)\n");
    expect(seenBeforeTool.get(typesCmd ?? "")).not.toContain("basedpyright");
    expect(seenBeforeTool.get(archCmd ?? "")).toContain("passed   basedpyright (0.0 s)\n");
    expect(seenBeforeTool.get(testCmd ?? "")).toContain("passed   lint-imports (0.0 s)\n");
    expect(seenBeforeTool.get(lintBaseCmd ?? "")).toContain("passed   pytest (0.0 s)\n");
    expect(seenBeforeTool.get(formatBaseCmd ?? "")).toContain(
      "passed   lint baseline has no stale entries (0.0 s)\n",
    );
    expect(seenBeforeTool.get(typeBaseCmd ?? "")).toContain(
      "passed   format baseline has no stale entries (0.0 s)\n",
    );
  });

  it("prints a failing step's stdout, stderr and explanations after its line, and lists failed steps at the end", () => {
    const { dir, record } = adoptedPython("broken", "new-code");
    writeFileSync(
      join(dir, ".numenor/ruff.toml"),
      `${readFileSync(join(dir, ".numenor/ruff.toml"), "utf8")}\n# edited\n`,
    );
    const runner = replayPython(record.steps, undefined, {
      override(line, base) {
        if (line.endsWith("ruff check")) {
          return { ...base, stderr: "ruff stderr warning\n" };
        }
        return base;
      },
    });
    const out = bufferOutput();

    const result = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner, output: out.output, clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(1);
    const text = out.text();
    expect(text).not.toContain("Summary:");

    // Non-tool failure prints its explanations right after its step line.
    const integrityIdx = text.indexOf("FAILED   .numenor/ is up to date (0.0 s)\n");
    const integrityWhyIdx = text.indexOf("These files differ from what Númenor");
    const formatIdx = text.indexOf("passed   ruff format --check (0.0 s)\n");
    expect(integrityIdx).toBeGreaterThanOrEqual(0);
    expect(integrityWhyIdx).toBeGreaterThan(integrityIdx);
    expect(formatIdx).toBeGreaterThan(integrityWhyIdx);

    // Tool failure prints stdout then stderr after its step line.
    const ruffLineIdx = text.indexOf("FAILED   ruff check (0.0 s)\n");
    const ruffOutIdx = text.indexOf("F401", ruffLineIdx);
    const ruffErrIdx = text.indexOf("ruff stderr warning\n", ruffLineIdx);
    const pyrightLineIdx = text.indexOf("FAILED   basedpyright (0.0 s)\n");
    expect(ruffLineIdx).toBeGreaterThan(formatIdx);
    expect(ruffOutIdx).toBeGreaterThan(ruffLineIdx);
    expect(ruffErrIdx).toBeGreaterThan(ruffOutIdx);
    expect(pyrightLineIdx).toBeGreaterThan(ruffErrIdx);

    // Summary lists all failed steps with their short details.
    expect(text).toContain(
      [
        "",
        "Finished in 0.0 s.",
        "Failed steps:",
        "  .numenor/ is up to date (.numenor/ruff.toml)",
        "  ruff check (exit code 1)",
        "  basedpyright (exit code 1)",
        "  pytest (exit code 1)",
        "4 of 11 steps failed, 1 skipped.",
        `Full output: ${LOG_REL}`,
        "",
      ].join("\n"),
    );
  });

  it("keeps warnings and notes from passing steps in the log only", () => {
    const { dir, record } = adoptedPython("clean");
    const runner = replayPython(record.steps, undefined, {
      override(line, base) {
        if (line.endsWith("ruff check")) {
          return {
            exitCode: 0,
            stdout: "All checks passed!\n",
            stderr: "warning: some tool warning\n",
          };
        }
        if (line.includes("pytest")) {
          return { exitCode: 5, stdout: "no tests ran\n", stderr: "" };
        }
        return base;
      },
    });
    const out = bufferOutput();

    const result = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner, output: out.output, clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(0);
    expect(out.text()).not.toContain("warning: some tool warning");
    expect(out.text()).not.toContain("no tests ran");
    expect(out.text()).not.toContain("pytest: passed (exit code 5)");

    const log = readFileSync(join(dir, LOG_REL), "utf8");
    expect(log).toContain("warning: some tool warning");
    expect(log).toContain("no tests ran");
    expect(log).toContain("pytest: passed (exit code 5)");
  });

  it("replaces the log on the next check, keeps finished steps when interrupted, and leaves it untouched when stopping before step 1", () => {
    const { dir, record } = adoptedPython("clean");
    const logPath = join(dir, LOG_REL);

    // First check writes a marker in the log.
    const firstRunner = replayPython(record.steps, undefined, {
      override(line, base) {
        return line.endsWith("ruff check")
          ? { exitCode: 0, stdout: "FIRST_CHECK_MARKER\n", stderr: "" }
          : base;
      },
    });
    expect(
      main(["check"], {
        version: record.kitVersion,
        cwd: dir,
        ports: { runner: firstRunner, clock: { now: () => 0 } },
      }).exitCode,
    ).toBe(0);
    expect(readFileSync(logPath, "utf8")).toContain("FIRST_CHECK_MARKER");

    // Second check replaces the log.
    const secondRunner = replayPython(record.steps, undefined, {
      override(line, base) {
        return line.endsWith("ruff check")
          ? { exitCode: 0, stdout: "SECOND_CHECK_MARKER\n", stderr: "" }
          : base;
      },
    });
    expect(
      main(["check"], {
        version: record.kitVersion,
        cwd: dir,
        ports: { runner: secondRunner, clock: { now: () => 0 } },
      }).exitCode,
    ).toBe(0);
    const secondLog = readFileSync(logPath, "utf8");
    expect(secondLog).toContain("SECOND_CHECK_MARKER");
    expect(secondLog).not.toContain("FIRST_CHECK_MARKER");

    // A check that throws halfway through leaves finished steps in the log (and replaces the old log).
    const crashingRunner = replayPython(record.steps, undefined, {
      onRun(line) {
        if (line.includes("basedpyright")) throw new Error("runner interrupted");
      },
    });
    expect(() =>
      main(["check"], {
        version: record.kitVersion,
        cwd: dir,
        ports: { runner: crashingRunner, clock: { now: () => 0 } },
      }),
    ).toThrow("runner interrupted");
    const partialLog = readFileSync(logPath, "utf8");
    expect(partialLog).not.toContain("SECOND_CHECK_MARKER");
    expect(partialLog).toContain("passed   .numenor/ is up to date (0.0 s)");
    expect(partialLog).toContain("passed   ruff format --check (0.0 s)");
    expect(partialLog).toContain("passed   ruff check (0.0 s)");
    expect(partialLog).not.toContain("basedpyright");

    // Stopping before the first step leaves the existing log unchanged: invalid numenor.json, missing numenor.json, outside git.
    const sentinel = "PREVIOUS_LOG_SENTINEL\n";
    writeFileSync(logPath, sentinel);
    const originalSettings = readFileSync(join(dir, "numenor.json"), "utf8");
    writeFileSync(join(dir, "numenor.json"), "{invalid json");
    expect(main(["check"], { version: record.kitVersion, cwd: dir }).exitCode).toBe(1);
    expect(readFileSync(logPath, "utf8")).toBe(sentinel);

    rmSync(join(dir, "numenor.json"));
    expect(main(["check"], { version: record.kitVersion, cwd: dir }).exitCode).toBe(1);
    expect(readFileSync(logPath, "utf8")).toBe(sentinel);
    writeFileSync(join(dir, "numenor.json"), originalSettings);

    const nonGit = mkdtempSync(join(tmpdir(), "numenor-no-git-"));
    temps.push(nonGit);
    writeFiles(nonGit, { [LOG_REL]: sentinel });
    expect(main(["check"], { version: record.kitVersion, cwd: nonGit }).exitCode).toBe(1);
    expect(readFileSync(join(nonGit, LOG_REL), "utf8")).toBe(sentinel);
    expect(existsSync(join(nonGit, LOG_REL))).toBe(true);
  });

  it("prints a skipped TypeScript tool step with its reason on stdout and its time in the log, and logs baselined tsc notes only", () => {
    const dir = mkdtempSync(join(tmpdir(), "numenor-check-output-ts-"));
    temps.push(dir);
    sh(dir, "git", "init", "-q", "-b", "main");
    sh(dir, "git", "config", "user.email", "t@example.com");
    sh(dir, "git", "config", "user.name", "t");
    writeFiles(dir, {
      ".gitignore": "node_modules/\n",
      "package.json": `${JSON.stringify({ name: "myapp", private: true, devDependencies: { typescript: "^6.0.3" } }, null, 2)}\n`,
      "node_modules/typescript/package.json": JSON.stringify({ version: "6.0.3" }),
      "src/core/bad.ts": 'export const n: number = "x";\n',
    });
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "start");

    const tscOutput =
      "src/core/bad.ts(1,14): error TS2322: Type 'string' is not assignable to type 'number'.\n";
    const tsRunner: ProcessRunner = {
      run(command, args) {
        if (command === "npx" && args.includes("tsc") && !args.includes("--noCheck")) {
          return { exitCode: 2, stdout: tscOutput, stderr: "" };
        }
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    };
    expect(
      main(["init", "--typescript", "--pattern", "hexagonal"], {
        version: "0.0.0",
        cwd: dir,
        ports: { runner: tsRunner },
      }).exitCode,
    ).toBe(0);
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "adopt");

    const out = bufferOutput();
    const result = main(["check"], {
      version: "0.0.0",
      cwd: dir,
      ports: { runner: tsRunner, output: out.output, clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(0);
    expect(out.text()).toContain("passed   tsc --noEmit (0.0 s)\n");
    expect(out.text()).not.toContain("every error is in the type baseline");
    expect(out.text()).toContain("skipped  npm test (package.json has no `test` script)\n");
    expect(out.text()).toContain("All 9 steps passed, 2 skipped.\n");

    const log = readFileSync(join(dir, LOG_REL), "utf8");
    expect(log).toContain("tsc --noEmit: passed (every error is in the type baseline)");
    expect(log).toContain("skipped  npm test (package.json has no `test` script) (0.0 s)");
    expect(log).toContain('skipped  loosening guard (on base branch "main") (0.0 s)');
  });
});

describe("check output to a reader that is slow or stops early", { timeout: 30_000 }, () => {
  const child = join(here, "output-child.ts");

  function pipeline(script: string, env: Record<string, string>) {
    return spawnSync("bash", ["-c", script], {
      encoding: "utf8",
      env: { ...process.env, NODE: process.execPath, CHILD: child, ...env },
      maxBuffer: 16 * 1024 * 1024,
    });
  }

  it("writes each step and the summary to the log before printing them", () => {
    const { dir, record } = adoptedPython("clean");
    const writes: { readonly text: string; readonly log: string }[] = [];
    const output: Output = {
      isTerminal: false,
      write(text) {
        writes.push({ text, log: readFileSync(join(dir, LOG_REL), "utf8") });
      },
      writeError: () => undefined,
    };

    const result = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner: replayPython(record.steps), output, clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(0);
    expect(writes.length).toBe(12);
    for (const { text, log } of writes) {
      const firstLine = text.split("\n").find((line) => line !== "") ?? "";
      expect(log).toContain(firstLine);
    }
    expect(writes.at(-1)?.log).toContain("All 10 steps passed, 1 skipped.");
  });

  it("finishes the check with its exit code and a complete log when the reader closes early", () => {
    const { dir, record } = adoptedPython("clean");

    const run = pipeline(
      '"$NODE" "$CHILD" check "$DIR" "$VERSION" "$CAPTURED" | head -n 1; echo "status ${PIPESTATUS[0]}" >&2',
      {
        DIR: dir,
        VERSION: record.kitVersion,
        CAPTURED: join(here, "fixtures/captured/clean.json"),
      },
    );

    expect(run.stderr).toBe("exit 1\nstatus 1\n");
    expect(run.stdout).toBe("passed   .numenor/ is up to date (0.0 s)\n");
    const log = readFileSync(join(dir, LOG_REL), "utf8");
    expect(log).toContain(`FAILED   ruff format --check (0.0 s)`);
    expect(log).toContain(`49 ${"y".repeat(2000)}\n`);
    expect(log).toContain("passed   pytest (0.0 s)");
    expect(log).toContain('skipped  loosening guard (on base branch "main") (0.0 s)');
    expect(log).toContain("Failed steps:\n  ruff format --check (exit code 1)\n");
    expect(log).toContain("1 of 11 steps failed, 1 skipped.");
  });

  it("writes more than 64 KB in full through the real adapters to a pipe whose reader starts late", () => {
    const { dir, record } = adoptedPython("clean");

    const run = pipeline(
      '"$NODE" "$CHILD" check "$DIR" "$VERSION" "$CAPTURED" | (sleep 0.5; cat)',
      {
        DIR: dir,
        VERSION: record.kitVersion,
        CAPTURED: join(here, "fixtures/captured/clean.json"),
      },
    );

    const expectedBigOutput = Array.from(
      { length: 50 },
      (_, i) => `${String(i)} ${"y".repeat(2000)}\n`,
    ).join("");
    expect(run.stderr).toBe("exit 1\n");
    expect(run.stdout.length).toBeGreaterThan(64 * 1024);
    expect(run.stdout).toContain(expectedBigOutput);
    expect(run.stdout).toContain(`1 of 11 steps failed, 1 skipped.\nFull output: ${LOG_REL}\n`);
    expect(run.stdout).not.toContain("running  ");
    expect(run.stdout).not.toContain("\r");
    expect(run.stdout).not.toContain("\x1b");
  });

  it("writes more than 64 KB in full to a non-blocking pipe with a slow reader", () => {
    const lines = 2000;
    const expected = Array.from(
      { length: lines },
      (_, index) => `${String(index)} ${"x".repeat(99)}\n`,
    ).join("");
    expect(expected.length).toBeGreaterThan(64 * 1024);

    const run = pipeline('"$NODE" "$CHILD" flood "$LINES" | (sleep 0.5; cat)', {
      LINES: String(lines),
    });

    expect(run.stderr).toBe("done\n");
    expect(run.stdout).toBe(expected);
  });
});

describe("check output of a failing tool step is limited to 100 lines", () => {
  function numbered(prefix: string, count: number): string {
    return Array.from({ length: count }, (_, index) => `${prefix} ${String(index + 1)}\n`).join("");
  }

  /** Runs `ruff check` once with the given output, failing it; other steps pass as in `clean`. */
  function failRuff(stdout: string, stderr: string) {
    const { dir, record } = adoptedPython("clean");
    let ruffRuns = 0;
    const runner = replayPython(record.steps, undefined, {
      override(line, base) {
        if (!line.endsWith("ruff check")) return base;
        ruffRuns += 1;
        return ruffRuns === 1 ? { exitCode: 1, stdout, stderr } : base;
      },
    });
    const out = bufferOutput();
    const result = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner, output: out.output, clock: { now: () => 0 } },
    });
    return { dir, result, text: out.text() };
  }

  it("prints all 100 lines of a failing step and no line saying lines were left out", () => {
    const run = failRuff(numbered("line", 100), "");

    expect(run.result.exitCode).toBe(1);
    expect(run.text).toContain(`FAILED   ruff check (0.0 s)\n${numbered("line", 100)}`);
    expect(run.text).not.toContain("left out");
  });

  it("prints the last 100 of 101 lines, says that one line was left out, and keeps all 101 in the log", () => {
    const run = failRuff(numbered("line", 101), "");

    expect(run.text).toContain(
      `FAILED   ruff check (0.0 s)\n(1 earlier line left out; the check log has them all)\n${numbered("line", 101).split("\n").slice(1).join("\n")}`,
    );
    expect(run.text).not.toContain("\nline 1\n");
    const log = readFileSync(join(run.dir, LOG_REL), "utf8");
    expect(log).toContain("\nline 1\n");
    expect(log).toContain("\nline 101\n");
  });

  it("counts standard output and standard error together, standard output first", () => {
    const run = failRuff(numbered("out", 60), numbered("err", 60));

    const expected = [
      "FAILED   ruff check (0.0 s)",
      "(20 earlier lines left out; the check log has them all)",
      ...numbered("out", 60).split("\n").slice(20, 60),
      ...numbered("err", 60).split("\n").slice(0, 60),
    ].join("\n");
    expect(run.text).toContain(`${expected}\n`);
    expect(run.text).not.toContain("out 20\n");
    const log = readFileSync(join(run.dir, LOG_REL), "utf8");
    expect(log).toContain(numbered("out", 60));
    expect(log).toContain(numbered("err", 60));
  });

  it("prints a step's explanations in full after its limited output", () => {
    const { dir, record } = adoptedPython("clean");
    writeFileSync(
      join(dir, ".numenor/ruff.toml"),
      `${readFileSync(join(dir, ".numenor/ruff.toml"), "utf8")}\n# edited\n`,
    );
    let ruffRuns = 0;
    const runner = replayPython(record.steps, undefined, {
      override(line, base) {
        if (!line.endsWith("ruff check")) return base;
        ruffRuns += 1;
        return ruffRuns === 1 ? { exitCode: 1, stdout: numbered("line", 150), stderr: "" } : base;
      },
    });
    const out = bufferOutput();

    main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner, output: out.output, clock: { now: () => 0 } },
    });

    const text = out.text();
    expect(text).toContain("These files differ from what Númenor");
    expect(text).toContain("(50 earlier lines left out; the check log has them all)\nline 51\n");
    expect(text).toContain("line 150\n");
    expect(text).not.toContain("\nline 50\n");
  });

  it("leaves npm notice run lines out of any failing step's printed output before applying the 100-line limit, while keeping them in the log", () => {
    const notices = "npm notice run myapp@1.0.0 check\nnpm notice run uv run ruff check\n";
    const run = failRuff(numbered("line", 100), notices);

    expect(run.result.exitCode).toBe(1);
    expect(run.text).toContain(`FAILED   ruff check (0.0 s)\n${numbered("line", 100)}`);
    expect(run.text).not.toContain("npm notice run ");
    expect(run.text).not.toContain("left out");
    const log = readFileSync(join(run.dir, LOG_REL), "utf8");
    expect(log).toContain(notices);
  });
});

describe("the check log's folder ignores itself", () => {
  const GITIGNORE_REL = "node_modules/.cache/numenor/.gitignore";

  function gitStatus(dir: string): string {
    return spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], {
      cwd: dir,
      encoding: "utf8",
    }).stdout;
  }

  it("leaves nothing under node_modules/ untracked when the project's .gitignore does not list it", () => {
    const { dir, record } = adoptedPython("clean");
    sh(dir, "git", "add", "-A");
    sh(dir, "git", "commit", "-q", "-m", "adopt");
    rmSync(join(dir, "node_modules"), { recursive: true, force: true });

    const result = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner: replayPython(record.steps), clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(0);
    expect(readFileSync(join(dir, LOG_REL), "utf8")).toContain("All 10 steps passed, 1 skipped.");
    expect(readFileSync(join(dir, GITIGNORE_REL), "utf8")).toBe("*\n");
    expect(gitStatus(dir)).toBe("");
  });

  it("leaves an existing .gitignore in the log's folder as it is", () => {
    const { dir, record } = adoptedPython("clean");
    writeFileSync(join(dir, GITIGNORE_REL), "check.log\n");

    const result = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner: replayPython(record.steps), clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(0);
    expect(readFileSync(join(dir, GITIGNORE_REL), "utf8")).toBe("check.log\n");
  });

  it("treats a .gitignore that cannot be written like a log that cannot be written", () => {
    const { dir, record } = adoptedPython("clean");
    const gitignorePath = join(dir, GITIGNORE_REL);
    rmSync(gitignorePath);
    const failingFs: FileSystem = {
      ...nodeFileSystem,
      writeText(path, text) {
        if (path === gitignorePath) throw new Error("EACCES: permission denied");
        nodeFileSystem.writeText(path, text);
      },
    };

    const result = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { fs: failingFs, runner: replayPython(record.steps), clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("All 10 steps passed, 1 skipped.\n");
    expect(result.stdout).not.toContain("Full output:");
    expect(result.stderr).toBe(
      "numenor check: could not write the check log (EACCES: permission denied); failing steps are printed in full.\n",
    );
    expect(existsSync(gitignorePath)).toBe(false);
  });
});

describe("when the check log cannot be written", () => {
  function numbered(prefix: string, count: number): string {
    return Array.from({ length: count }, (_, index) => `${prefix} ${String(index + 1)}\n`).join("");
  }

  function blockLogFolder(dir: string): void {
    rmSync(join(dir, "node_modules/.cache/numenor"), { recursive: true, force: true });
    mkdirSync(join(dir, "node_modules/.cache"), { recursive: true });
    writeFileSync(join(dir, "node_modules/.cache/numenor"), "not a directory\n");
  }

  it("warns once on stderr, runs every step, omits the log path and exits 0 on a passing check", () => {
    const { dir, record } = adoptedPython("clean");
    blockLogFolder(dir);

    const result = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner: replayPython(record.steps), clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(
      [
        "passed   .numenor/ is up to date (0.0 s)",
        "passed   ruff format --check (0.0 s)",
        "passed   ruff check (0.0 s)",
        "passed   basedpyright (0.0 s)",
        "passed   lint-imports (0.0 s)",
        "passed   pytest (0.0 s)",
        "passed   lint baseline has no stale entries (0.0 s)",
        "passed   format baseline has no stale entries (0.0 s)",
        "passed   type baseline has no stale entries (0.0 s)",
        "passed   module placement (0.0 s)",
        'skipped  loosening guard (on base branch "main")',
        "",
        "Finished in 0.0 s.",
        "All 10 steps passed, 1 skipped.",
        "",
      ].join("\n"),
    );
    expect(result.stdout).not.toContain("Full output:");
    expect(result.stdout).not.toContain("could not write the check log");
    const warnings = result.stderr.trimEnd().split("\n");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(
      /^numenor check: could not write the check log \(.+\); failing steps are printed in full\.$/,
    );
  });

  it("prints a failing step's full output without the 100-line limit, warns once and exits 1", () => {
    const { dir, record } = adoptedPython("clean");
    blockLogFolder(dir);
    let ruffRuns = 0;
    const runner = replayPython(record.steps, undefined, {
      override(line, base) {
        if (line.endsWith("ruff format --check")) {
          return { exitCode: 1, stdout: numbered("fmt", 110), stderr: "" };
        }
        if (line.endsWith("ruff check")) {
          ruffRuns += 1;
          return ruffRuns === 1
            ? { exitCode: 1, stdout: numbered("out", 80), stderr: numbered("err", 40) }
            : base;
        }
        return base;
      },
    });

    const result = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner, clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(
      `FAILED   ruff format --check (0.0 s)\n${numbered("fmt", 110)}`,
    );
    expect(result.stdout).toContain(
      `FAILED   ruff check (0.0 s)\n${numbered("out", 80)}${numbered("err", 40)}`,
    );
    expect(result.stdout).not.toContain("left out");
    expect(result.stdout).not.toContain("Full output:");
    const warnings = result.stderr.trimEnd().split("\n");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(
      /^numenor check: could not write the check log \(.+\); failing steps are printed in full\.$/,
    );
  });

  it("switches to full output with a single warning when writing the log fails partway through", () => {
    const { dir, record } = adoptedPython("clean");
    const logPath = join(dir, LOG_REL);
    let logWrites = 0;
    const failingFs: FileSystem = {
      ...nodeFileSystem,
      writeText(path, text) {
        if (path === logPath) {
          logWrites += 1;
          // Allow start() (write 1), step 1 (.numenor/) (write 2), and step 2 (ruff format) (write 3).
          // Fail from step 3 (ruff check) onwards.
          if (logWrites >= 4) throw new Error("ENOSPC: no space left on device");
        }
        nodeFileSystem.writeText(path, text);
      },
    };
    let ruffRuns = 0;
    let pyrightRuns = 0;
    const runner = replayPython(record.steps, undefined, {
      override(line, base) {
        if (line.endsWith("ruff format --check")) {
          return { exitCode: 1, stdout: numbered("fmt", 120), stderr: "" };
        }
        if (line.endsWith("ruff check")) {
          ruffRuns += 1;
          return ruffRuns === 1 ? { exitCode: 1, stdout: numbered("lint", 120), stderr: "" } : base;
        }
        if (line.endsWith("basedpyright")) {
          pyrightRuns += 1;
          return pyrightRuns === 1
            ? { exitCode: 1, stdout: numbered("type", 120), stderr: "" }
            : base;
        }
        return base;
      },
    });

    const result = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { fs: failingFs, runner, clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(1);
    // Step 2 failed while the log was still writable, so its printed output used the 100-line limit.
    expect(result.stdout).toContain(
      "FAILED   ruff format --check (0.0 s)\n(20 earlier lines left out; the check log has them all)\nfmt 21\n",
    );
    expect(result.stdout).not.toContain("\nfmt 20\n");
    // Step 3 (where writing failed) and step 4 (after it) both printed their full output.
    expect(result.stdout).toContain(`FAILED   ruff check (0.0 s)\n${numbered("lint", 120)}`);
    expect(result.stdout).toContain(`FAILED   basedpyright (0.0 s)\n${numbered("type", 120)}`);
    expect(result.stdout).not.toContain("Full output:");
    // Only one warning, with the caught error's message, and no further attempts to write the log.
    expect(result.stderr).toBe(
      "numenor check: could not write the check log (ENOSPC: no space left on device); failing steps are printed in full.\n",
    );
    expect(logWrites).toBe(4);
  });
});

describe("running line in a terminal", () => {
  const CLEAR = "\r\x1b[K";

  it("prints `running  <name>` before each step and replaces it on finish in a terminal, with the same log", () => {
    const { dir, record } = adoptedPython("clean");
    const nonTermOut = bufferOutput(false);
    const nonTermResult = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: {
        runner: replayPython(record.steps),
        output: nonTermOut.output,
        clock: { now: () => 0 },
      },
    });
    expect(nonTermResult.exitCode).toBe(0);
    const nonTermLog = readFileSync(join(dir, LOG_REL), "utf8");

    const termOut = bufferOutput(true);
    const seenBeforeTool = new Map<string, string>();
    const runner = replayPython(record.steps, undefined, {
      onRun(line) {
        if (!seenBeforeTool.has(line)) seenBeforeTool.set(line, termOut.text());
      },
    });
    const termResult = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner, output: termOut.output, clock: { now: () => 0 } },
    });
    expect(termResult).toEqual({ exitCode: 0, stdout: "", stderr: "" });
    const termLog = readFileSync(join(dir, LOG_REL), "utf8");

    // While a step's tool runs, its running line is already shown without a newline.
    const [formatCmd, lintCmd] = record.steps.map((step) => step.command);
    expect(seenBeforeTool.get(formatCmd ?? "")).toBe(
      `running  .numenor/ is up to date${CLEAR}passed   .numenor/ is up to date (0.0 s)\nrunning  ruff format --check`,
    );
    expect(seenBeforeTool.get(lintCmd ?? "")?.endsWith("\nrunning  ruff check")).toBe(true);

    // Every step (passed and skipped) prints `running  <name>` and replaces it with its result line.
    const expectedSteps = [
      ["running  .numenor/ is up to date", "passed   .numenor/ is up to date (0.0 s)"],
      ["running  ruff format --check", "passed   ruff format --check (0.0 s)"],
      ["running  ruff check", "passed   ruff check (0.0 s)"],
      ["running  basedpyright", "passed   basedpyright (0.0 s)"],
      ["running  lint-imports", "passed   lint-imports (0.0 s)"],
      ["running  pytest", "passed   pytest (0.0 s)"],
      [
        "running  lint baseline has no stale entries",
        "passed   lint baseline has no stale entries (0.0 s)",
      ],
      [
        "running  format baseline has no stale entries",
        "passed   format baseline has no stale entries (0.0 s)",
      ],
      [
        "running  type baseline has no stale entries",
        "passed   type baseline has no stale entries (0.0 s)",
      ],
      ["running  module placement", "passed   module placement (0.0 s)"],
      ["running  loosening guard", 'skipped  loosening guard (on base branch "main")'],
    ] as const;
    expect(termOut.text()).toBe(
      [
        ...expectedSteps.map(([running, result]) => `${running}${CLEAR}${result}`),
        "",
        "Finished in 0.0 s.",
        "All 10 steps passed, 1 skipped.",
        `Full output: ${LOG_REL}`,
        "",
      ].join("\n"),
    );

    // Non-terminal output matches ticket 01 exactly, with no running text or control characters.
    expect(nonTermOut.text()).toBe(
      [
        ...expectedSteps.map(([, result]) => result),
        "",
        "Finished in 0.0 s.",
        "All 10 steps passed, 1 skipped.",
        `Full output: ${LOG_REL}`,
        "",
      ].join("\n"),
    );
    expect(nonTermOut.text()).not.toContain("running  ");
    expect(nonTermOut.text()).not.toContain("\r");
    expect(nonTermOut.text()).not.toContain("\x1b");

    // The check log is identical in both cases and never contains the running line.
    expect(termLog).toBe(nonTermLog);
    expect(termLog).not.toContain("running  ");
    expect(termLog).not.toContain("\r");
    expect(termLog).not.toContain("\x1b");
  });

  it("clears the running line before warning on stderr if writing the log fails mid-check", () => {
    const { dir, record } = adoptedPython("clean");
    const logPath = join(dir, LOG_REL);
    let logWrites = 0;
    const failingFs: FileSystem = {
      ...nodeFileSystem,
      writeText(path, text) {
        if (path === logPath) {
          logWrites += 1;
          if (logWrites >= 3) throw new Error("ENOSPC");
        }
        nodeFileSystem.writeText(path, text);
      },
    };
    const events: string[] = [];
    const output: Output = {
      isTerminal: true,
      write(text) {
        events.push(`out:${text}`);
      },
      writeError(text) {
        events.push(`err:${text}`);
      },
    };

    const result = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { fs: failingFs, runner: replayPython(record.steps), output, clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(0);
    const errIndex = events.findIndex((entry) => entry.startsWith("err:"));
    expect(errIndex).toBeGreaterThan(0);
    expect(events[errIndex - 2]).toBe("out:running  ruff format --check");
    expect(events[errIndex - 1]).toBe(`out:${CLEAR}`);
    expect(events[errIndex]).toBe(
      "err:numenor check: could not write the check log (ENOSPC); failing steps are printed in full.\n",
    );
    expect(events[errIndex + 1]).toBe("out:passed   ruff format --check (0.0 s)\n");
  });

  it("replaces `running  <name>` with the FAILED line and failure details on a failing step", () => {
    const { dir, record } = adoptedPython("broken", "new-code");
    const nonTermOut = bufferOutput(false);
    main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: {
        runner: replayPython(record.steps),
        output: nonTermOut.output,
        clock: { now: () => 0 },
      },
    });
    const nonTermLog = readFileSync(join(dir, LOG_REL), "utf8");

    const termOut = bufferOutput(true);
    const result = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: {
        runner: replayPython(record.steps),
        output: termOut.output,
        clock: { now: () => 0 },
      },
    });
    const termLog = readFileSync(join(dir, LOG_REL), "utf8");

    expect(result.exitCode).toBe(1);
    expect(termOut.text()).toContain(`running  ruff check${CLEAR}FAILED   ruff check (0.0 s)\n`);
    expect(termOut.text()).toContain("F401");
    expect(nonTermOut.text()).not.toContain("running  ");
    expect(nonTermOut.text()).not.toContain("\r");
    expect(nonTermOut.text()).not.toContain("\x1b");
    expect(termLog).toBe(nonTermLog);
  });

  it("replaces `running  <name>` before the step's output in `--verbose` mode", () => {
    const { dir, record } = adoptedPython("clean");
    const nonTermOut = bufferOutput(false);
    main(["check", "--verbose"], {
      version: record.kitVersion,
      cwd: dir,
      ports: {
        runner: replayPython(record.steps),
        output: nonTermOut.output,
        clock: { now: () => 0 },
      },
    });
    const nonTermLog = readFileSync(join(dir, LOG_REL), "utf8");

    const termOut = bufferOutput(true);
    const result = main(["check", "--verbose"], {
      version: record.kitVersion,
      cwd: dir,
      ports: {
        runner: replayPython(record.steps),
        output: termOut.output,
        clock: { now: () => 0 },
      },
    });
    const termLog = readFileSync(join(dir, LOG_REL), "utf8");

    expect(result.exitCode).toBe(0);
    const [formatCmd] = record.steps.map((step) => step.command);
    expect(termOut.text()).toContain(
      `running  .numenor/ is up to date${CLEAR}passed   .numenor/ is up to date (0.0 s)\n\n`,
    );
    expect(termOut.text()).toContain(`running  ruff format --check${CLEAR}$ ${formatCmd ?? ""}\n`);
    expect(termOut.text()).toContain(
      `running  loosening guard${CLEAR}skipped  loosening guard (on base branch "main") (0.0 s)\n\n`,
    );
    expect(nonTermOut.text()).not.toContain("running  ");
    expect(nonTermOut.text()).not.toContain("\r");
    expect(nonTermOut.text()).not.toContain("\x1b");
    expect(termLog).toBe(nonTermLog);
  });
});

describe("check log path in subfolder projects", () => {
  function adoptedSubfolderPython(project: string) {
    const record = capturedPython(project);
    const repoDir = mkdtempSync(join(tmpdir(), "numenor-check-sub-"));
    temps.push(repoDir);
    const sub = join(repoDir, "packages/app");
    cpSync(join(here, "fixtures/projects", project), sub, { recursive: true });
    writeFiles(repoDir, { "README.md": "# monorepo\n" });
    sh(repoDir, "git", "init", "-q", "-b", "main");
    sh(repoDir, "git", "config", "user.email", "t@example.com");
    sh(repoDir, "git", "config", "user.name", "t");
    sh(repoDir, "git", "add", "-A");
    sh(repoDir, "git", "commit", "-q", "-m", "start");
    const init = main(["init", "--python", "--pattern", "hexagonal", "--package", "myapp"], {
      version: record.kitVersion,
      cwd: sub,
      ports: { runner: replayPython(record.initSteps, record.typeBaseline) },
    });
    expect(init.exitCode).toBe(0);
    return { repoDir, sub, record };
  }

  function extractPrintedLogPath(stdout: string): string {
    const match = /^Full output: (.+)$/m.exec(stdout);
    expect(match).not.toBeNull();
    return match?.[1] ?? "";
  }

  it("prints the absolute path of the written check log from the subfolder or a folder inside it", () => {
    const { sub, record } = adoptedSubfolderPython("clean");
    const expectedLog = join(realpathSync(sub), LOG_REL);

    const fromProject = main(["check"], {
      version: record.kitVersion,
      cwd: sub,
      ports: { runner: replayPython(record.steps), clock: { now: () => 0 } },
    });
    expect(fromProject.exitCode).toBe(0);
    const projectPrinted = extractPrintedLogPath(fromProject.stdout);
    expect(isAbsolute(projectPrinted)).toBe(true);
    expect(projectPrinted).toBe(expectedLog);
    expect(existsSync(projectPrinted)).toBe(true);
    expect(readFileSync(projectPrinted, "utf8")).toContain("All 10 steps passed, 1 skipped.");

    const nested = join(sub, "myapp/nested");
    mkdirSync(nested, { recursive: true });
    const fromNested = main(["check"], {
      version: record.kitVersion,
      cwd: nested,
      ports: { runner: replayPython(record.steps), clock: { now: () => 0 } },
    });
    expect(fromNested.exitCode).toBe(0);
    const nestedPrinted = extractPrintedLogPath(fromNested.stdout);
    expect(isAbsolute(nestedPrinted)).toBe(true);
    expect(nestedPrinted).toBe(expectedLog);
    expect(existsSync(nestedPrinted)).toBe(true);
  });

  it("prints the absolute check log path with --verbose from a subfolder or inside it", () => {
    const { sub, record } = adoptedSubfolderPython("clean");
    const expectedLog = join(realpathSync(sub), LOG_REL);

    const fromProject = main(["check", "--verbose"], {
      version: record.kitVersion,
      cwd: sub,
      ports: { runner: replayPython(record.steps), clock: { now: () => 0 } },
    });
    expect(fromProject.exitCode).toBe(0);
    expect(extractPrintedLogPath(fromProject.stdout)).toBe(expectedLog);

    const nested = join(sub, "myapp");
    const fromNested = main(["check", "--verbose"], {
      version: record.kitVersion,
      cwd: nested,
      ports: { runner: replayPython(record.steps), clock: { now: () => 0 } },
    });
    expect(fromNested.exitCode).toBe(0);
    expect(extractPrintedLogPath(fromNested.stdout)).toBe(expectedLog);
    expect(existsSync(expectedLog)).toBe(true);
  });

  it("keeps the relative check log path at the repository root, even from a folder inside it or with --verbose", () => {
    const { dir, record } = adoptedPython("clean");

    const fromRoot = main(["check"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner: replayPython(record.steps), clock: { now: () => 0 } },
    });
    expect(fromRoot.exitCode).toBe(0);
    expect(extractPrintedLogPath(fromRoot.stdout)).toBe(LOG_REL);

    const fromNested = main(["check"], {
      version: record.kitVersion,
      cwd: join(dir, "myapp"),
      ports: { runner: replayPython(record.steps), clock: { now: () => 0 } },
    });
    expect(fromNested.exitCode).toBe(0);
    expect(extractPrintedLogPath(fromNested.stdout)).toBe(LOG_REL);

    const verbose = main(["check", "--verbose"], {
      version: record.kitVersion,
      cwd: dir,
      ports: { runner: replayPython(record.steps), clock: { now: () => 0 } },
    });
    expect(verbose.exitCode).toBe(0);
    expect(extractPrintedLogPath(verbose.stdout)).toBe(LOG_REL);
  });
});
