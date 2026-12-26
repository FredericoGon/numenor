import { describe, expect, it } from "vitest";
import { runCli } from "../src/core/cli.ts";
import type { Language, LanguageRegistry } from "../src/core/languages/language.ts";
import { LANGUAGES } from "../src/core/languages/registry.ts";
import type { FileSystem, Git, Ports } from "../src/core/ports.ts";
import type { LanguageSettings } from "../src/core/settings.ts";

const ROOT = "/repo";

function memoryFs(files: Map<string, string>): FileSystem {
  const isDir = (path: string): boolean =>
    [...files.keys()].some((key) => key.startsWith(`${path}/`));
  return {
    exists: (path) => files.has(path) || isDir(path),
    isDirectory: isDir,
    readDirectory: (path) => [
      ...new Set(
        [...files.keys()]
          .filter((key) => key.startsWith(`${path}/`))
          .map((key) => key.slice(path.length + 1).split("/")[0] ?? ""),
      ),
    ],
    readText(path) {
      const text = files.get(path);
      if (text === undefined) throw new Error(`missing ${path}`);
      return text;
    },
    writeText: (path, text) => void files.set(path, text),
    realPath: (path) => path,
    remove: (path) => void files.delete(path),
    copyToTempDir: (src) => `${src}.tmp`,
    removeDirectory: () => undefined,
  };
}

const GIT: Git = {
  topLevel: () => ROOT,
  hasTrackedChanges: () => false,
  currentBranch: () => "main",
  resolveCommit: () => "c1",
  mergeBase: () => "c1",
  showFile: () => undefined,
  changedFiles: () => [],
  initSnapshot: () => true,
  ignoredFiles: () => [],
  modifiedFiles: () => [],
};

function portsFor(
  numenorJson: object,
  languages: LanguageRegistry,
  steps: string[] = [],
  printed: string[] = [],
): Ports {
  const files = new Map([[`${ROOT}/numenor.json`, JSON.stringify(numenorJson)]]);
  return {
    fs: memoryFs(files),
    git: GIT,
    runner: {
      run(command, args) {
        steps.push([command, ...args].join(" "));
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    },
    output: {
      isTerminal: false,
      write: (text) => void printed.push(text),
      writeError: () => undefined,
    },
    clock: { now: () => 0 },
    kit: () => {
      throw new Error("the fake language needs no kit");
    },
    languages,
  };
}

const COMMON = { version: 1, pattern: "hexagonal", baseBranch: "main", legacyModules: [] };

describe("an unknown language in numenor.json", () => {
  const ports = portsFor({ ...COMMON, language: "cobol" }, LANGUAGES);

  it.each([
    ["check", ["check"]],
    ["upgrade", ["upgrade"]],
    ["baseline --report", ["baseline", "--report"]],
    ["baseline --shrink", ["baseline", "--shrink"]],
    ["approve-loosening", ["approve-loosening", "--reason", "x"]],
  ])("is reported as an error by %s", (_name, args) => {
    const result = runCli(args, "0.0.0", ROOT, ports);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('the language "cobol"');
  });

  it("is an error when `language` is missing", () => {
    const missing = portsFor({ ...COMMON }, LANGUAGES);
    const result = runCli(["check"], "0.0.0", ROOT, missing);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("language");
  });

  it("does not fall back to Python, nor take names from Object.prototype", () => {
    for (const language of ["toString", "__proto__", "constructor"]) {
      const result = runCli(["check"], "0.0.0", ROOT, portsFor({ ...COMMON, language }, LANGUAGES));
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(`the language "${language}"`);
    }
  });
});

interface FakeSettings extends LanguageSettings {
  readonly language: "fake";
}

const FAKE: Language<FakeSettings> = {
  id: "fake",
  initFlag: "--fake",
  parseSettings: (parsed) => parsed as unknown as FakeSettings,
  serializeSettings: (settings) => JSON.stringify(settings),
  kitFiles: () => ({}),
  steps: () => [{ name: "fake-tool", tool: "fake", args: ["--run"] }],
  skipStep: () => undefined,
  judgeStep: (_ports, _root, _step, run) => ({ ok: run.exitCode === 0 }),
  failureNote: () => undefined,
  staleEntries: (_ports, _root, _settings, kind) => ({
    stale: kind === "lint" ? [{ kind: "lint", file: "a.fake", rule: "R1" }] : [],
  }),
  shrinkBaselines: () => ({ stale: [{ kind: "format", file: "b.fake" }] }),
  debt: (_ports, _root, _settings, sink) => {
    sink.lint("a.fake", "R1", 2);
    sink.architecture("old.fake");
  },
  placement: () => ({ unlisted: ["new.fake"], stale: [] }),
  describePlacement: () => ({ noun: "things", layersDir: "fake-src" }),
  upgradeFiles: () => [],
  looseningFindings: () => ({ status: "found", loosenings: [] }),
  init: () => ({ exitCode: 0, stdout: "fake init\n", stderr: "" }),
  upgrade: () => ({ exitCode: 0, stdout: "fake upgrade\n", stderr: "" }),
};

describe("a throwaway language", () => {
  const registry: LanguageRegistry = { ...LANGUAGES, fake: FAKE };
  const settings = { ...COMMON, language: "fake" };

  it("is checked by the shared engine from one registry line", () => {
    const steps: string[] = [];
    const printed: string[] = [];
    const result = runCli(["check"], "0.0.0", ROOT, portsFor(settings, registry, steps, printed));
    const stdout = printed.join("");
    expect(steps).toEqual(["fake --run"]);
    expect(result.exitCode).toBe(1);
    expect(stdout).toContain("lint baseline: a.fake R1 (no violation)");
    expect(stdout).toContain("New things outside fake-src/{core,adapters,entrypoints}:");
    expect(stdout).toContain("  new.fake");
    expect(stdout).toContain("passed   fake-tool (0.0 s)");
  });

  it("is reported on, shrunk and upgraded by the shared commands", () => {
    const ports = portsFor(settings, registry);
    const report = runCli(["baseline", "--report"], "0.0.0", ROOT, ports);
    expect(report.stdout).toContain("a.fake (2)");
    expect(report.stdout).toContain("old.fake (1)");
    const shrink = runCli(["baseline", "--shrink"], "0.0.0", ROOT, ports);
    expect(shrink.stdout).toContain("format baseline: b.fake (already formatted)");
    expect(runCli(["upgrade"], "0.0.0", ROOT, ports).stdout).toBe("fake upgrade\n");
  });

  it("is chosen by its init flag", () => {
    const ports = portsFor(settings, registry);
    expect(runCli(["init", "--fake"], "0.0.0", ROOT, ports).stdout).toBe("fake init\n");
    const both = runCli(["init", "--fake", "--python"], "0.0.0", ROOT, ports);
    expect(both.exitCode).toBe(1);
    expect(both.stderr).toContain("--python and --fake cannot be used together");
  });
});
