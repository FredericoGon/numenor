import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { main } from "../src/entrypoints/main.ts";

const enabled = process.env.NUMENOR_E2E === "1";
const TEN_MINUTES = 10 * 60 * 1000;
const temps: string[] = [];

afterAll(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): void {
  const run = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
}

function write(dir: string, path: string, text: string): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}

function numenor(dir: string, ...args: string[]) {
  return main(args, { version: "0.0.0", cwd: dir });
}

/** A throwaway Python project with violations in existing code, committed on `main`. */
function throwawayProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "numenor-e2e-"));
  temps.push(dir);
  cpSync(new URL("fixtures/projects/legacy", import.meta.url).pathname, dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "t@example.com");
  git(dir, "config", "user.name", "t");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "start");
  return dir;
}

describe.skipIf(!enabled)("end to end with real uv and tools (NUMENOR_E2E=1)", () => {
  it(
    "holds the ratchet: init passes, new violations fail, loosening needs approval",
    () => {
      const dir = throwawayProject();

      const init = numenor(
        dir,
        ...["init", "--python", "--pattern", "hexagonal", "--package", "myapp"],
      );
      expect(init.stderr).toBe("");
      expect(init.exitCode).toBe(0);
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "adopt");

      const adopted = numenor(dir, "check");
      expect(adopted.stderr).toBe("");
      expect(adopted.exitCode).toBe(0);

      write(dir, "myapp/core/fresh.py", "import os\n\n\ndef bad( x ):\n    return x\n");
      const withNewViolation = numenor(dir, "check");
      expect(withNewViolation.exitCode).toBe(1);
      expect(withNewViolation.stdout).toContain("FAILED");
      rmSync(join(dir, "myapp/core/fresh.py"));

      git(dir, "checkout", "-q", "-b", "feature");
      const legacy = join(dir, "myapp/legacy.py");
      writeFileSync(legacy, `${readFileSync(legacy, "utf8")}\n# total([1, 2])\n`);
      const pyprojectPath = join(dir, "pyproject.toml");
      const pyproject = readFileSync(pyprojectPath, "utf8").replace('"I001"]', '"I001", "ERA001"]');
      writeFileSync(pyprojectPath, pyproject);
      const grown = numenor(dir, "check");
      expect(grown.exitCode).toBe(1);
      expect(grown.stdout).toContain("lint baseline: added myapp/legacy.py ERA001");

      const approve = numenor(dir, "approve-loosening", "--reason", "legacy code needs ERA001");
      expect(approve.stderr).toBe("");
      expect(approve.exitCode).toBe(0);
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "approve loosening");

      const approved = numenor(dir, "check");
      expect(approved.stdout).toContain("approved in");
      expect(approved.exitCode).toBe(0);
    },
    TEN_MINUTES,
  );

  it(
    "rejects a blanket noqa and a bare type: ignore in new code",
    () => {
      const dir = throwawayProject();
      numenor(dir, ...["init", "--python", "--pattern", "hexagonal", "--package", "myapp"]);
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "adopt");
      write(
        dir,
        "myapp/core/fresh.py",
        "import os  # noqa\n\nvalue: int = 'a'  # type: ignore\nother: int = 'b'  # pyright: ignore\n",
      );
      const result = numenor(dir, "check");
      expect(result.exitCode).toBe(1);
      expect(result.stdout).toMatch(/PGH004/);
      // A bare `# type: ignore` silences nothing, so the error it was meant to hide is reported.
      expect(result.stdout).toMatch(/fresh\.py:3:\d+ - error: .*\n.*reportAssignmentType/);
      expect(result.stdout).toMatch(/reportIgnoreCommentWithoutRule/);
    },
    TEN_MINUTES,
  );

  it(
    "passes after init on a project with a symlinked script, and reports its debt once",
    () => {
      const dir = throwawayProject();
      write(dir, "tools/script.py", "import os\ndef run(x):\n    return x\n");
      symlinkSync("tools/script.py", join(dir, "script.py"));
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "symlinked script");

      const init = numenor(
        dir,
        ...["init", "--python", "--pattern", "hexagonal", "--package", "myapp"],
      );
      expect(init.stderr).toBe("");
      expect(init.exitCode).toBe(0);
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "adopt");

      const adopted = numenor(dir, "check");
      expect(adopted.stderr).toBe("");
      expect(adopted.exitCode).toBe(0);

      const report = numenor(dir, "baseline", "--report").stdout;
      expect(report).toMatch(/^tools\/script\.py \(\d+, also reached as script\.py\)$/m);
      expect(report).not.toMatch(/^script\.py/m);
    },
    TEN_MINUTES,
  );
});
