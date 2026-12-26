import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runCli } from "../src/core/cli.ts";
import {
  evaluateLooseningGuard,
  formatLooseningFailure,
  looseningFingerprint,
} from "../src/core/loosening.ts";
import { LANGUAGES } from "../src/core/languages/registry.ts";
import type { PythonKit } from "../src/core/languages/python/kit.ts";
import type { PythonSettings } from "../src/core/languages/python/settings.ts";
import type { FileSystem, Git, Ports } from "../src/core/ports.ts";
import { serializeSettings } from "../src/core/settings.ts";

const here = new URL(".", import.meta.url).pathname;

const REAL_TYPE_BASELINE = (
  JSON.parse(readFileSync(join(here, "fixtures/captured/legacy.json"), "utf8")) as {
    typeBaseline: string;
  }
).typeBaseline;

const BASE_SETTINGS: PythonSettings = {
  version: 1,
  language: "python",
  pattern: "hexagonal",
  package: "myapp",
  packageRoot: ".",
  baseBranch: "main",
  legacyModules: ["myapp.legacy"],
};

const BASE_PYPROJECT = [
  "[project]",
  'name = "myapp"',
  'version = "0.0.0"',
  'requires-python = ">=3.12"',
  "",
  "[tool.ruff]",
  'extend = ".numenor/ruff.toml"',
  "",
  "[tool.ruff.lint.extend-per-file-ignores]",
  '"myapp/legacy.py" = ["F401"]',
  "",
  "[tool.ruff.format]",
  'exclude = ["myapp/legacy.py"]',
  "",
  "[tool.basedpyright]",
  'extends = ".numenor/basedpyright.toml"',
  "",
].join("\n");

function memoryFs(root: string, files: Record<string, string>): FileSystem {
  const map = new Map<string, string>();
  for (const [rel, text] of Object.entries(files)) {
    map.set(`${root}/${rel}`.replaceAll("//", "/"), text);
  }
  const normalize = (p: string) => p.replace(/\/+$/, "");
  const isDir = (p: string) => {
    const prefix = `${normalize(p)}/`;
    if (normalize(p) === normalize(root)) return true;
    for (const key of map.keys()) {
      if (key.startsWith(prefix)) return true;
    }
    return false;
  };
  return {
    exists: (p) => map.has(normalize(p)) || isDir(p),
    isDirectory: isDir,
    readDirectory(p) {
      const prefix = `${normalize(p)}/`;
      const entries = new Set<string>();
      for (const key of map.keys()) {
        if (!key.startsWith(prefix)) continue;
        const rest = key.slice(prefix.length);
        const first = rest.split("/")[0];
        if (first !== undefined && first !== "") entries.add(first);
      }
      return [...entries];
    },
    readText: (p) => {
      const text = map.get(normalize(p));
      if (text === undefined) throw new Error(`missing ${p}`);
      return text;
    },
    writeText: (p, text) => {
      map.set(normalize(p), text);
    },
    realPath: (p) => p,
    remove: (p) => {
      map.delete(normalize(p));
    },
    copyToTempDir: (src) => `${normalize(src)}.tmp`,
    removeDirectory: () => undefined,
  };
}

interface FakeGitOptions {
  readonly branch?: string | undefined;
  readonly refs?: Record<string, string>;
  readonly mergeBases?: Record<string, string>;
  readonly commits?: Record<string, Record<string, string>>;
  readonly changedFiles?: readonly string[];
}

function fakePorts(
  currentFiles: Record<string, string>,
  gitOptions: FakeGitOptions = {},
): { ports: Ports; fs: FileSystem } {
  const root = "/repo";
  const fs = memoryFs(root, currentFiles);
  const refs = gitOptions.refs ?? { HEAD: "c-feat", main: "c-base" };
  const mergeBases = gitOptions.mergeBases ?? { "c-feat:c-base": "c-base" };
  const commits = gitOptions.commits ?? {
    "c-base": {
      "numenor.json": serializeSettings(BASE_SETTINGS),
      "pyproject.toml": BASE_PYPROJECT,
      ".basedpyright/baseline.json": REAL_TYPE_BASELINE,
    },
  };
  const branch = "branch" in gitOptions ? gitOptions.branch : "feat";

  const git: Git = {
    topLevel: () => root,
    hasTrackedChanges: () => false,
    currentBranch: () => branch,
    resolveCommit: (_root, rev) => refs[rev],
    mergeBase: (_root, a, b) => mergeBases[`${a}:${b}`] ?? mergeBases[`${b}:${a}`],
    showFile: (_root, rev, path) => commits[rev]?.[path],
    changedFiles: () => gitOptions.changedFiles ?? [],
    initSnapshot: () => true,
    ignoredFiles: () => [],
    modifiedFiles: () => [],
  };

  const dummyKit: PythonKit = {
    ruffToml: "",
    basedpyrightToml: "",
    versions: { ruff: "0.17.7" },
    pages: {},
    guidanceSection: "",
    standardsLinkBlock: "",
  };

  return {
    fs,
    ports: {
      fs,
      git,
      runner: { run: () => ({ exitCode: 0, stdout: "", stderr: "" }) },
      output: { isTerminal: false, write: () => undefined, writeError: () => undefined },
      clock: { now: () => 0 },
      kit: () => dummyKit,
      languages: LANGUAGES,
    },
  };
}

function baseWorkingFiles(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    "numenor.json": serializeSettings(BASE_SETTINGS),
    "pyproject.toml": BASE_PYPROJECT,
    ".basedpyright/baseline.json": REAL_TYPE_BASELINE,
    ...overrides,
  };
}

describe("loosening detection in core", () => {
  it("passes when nothing is looser than the merge-base, including shrunk baselines", () => {
    const shrunkSettings: PythonSettings = { ...BASE_SETTINGS, legacyModules: [] };
    const shrunkPyproject = [
      "[project]",
      'name = "myapp"',
      'requires-python = ">=3.12"',
      "",
      "[tool.ruff]",
      'extend = ".numenor/ruff.toml"',
      "",
      "[tool.basedpyright]",
      'extends = ".numenor/basedpyright.toml"',
      'reportImplicitOverride = "error"',
      "",
    ].join("\n");
    const { ports } = fakePorts(
      baseWorkingFiles({
        "numenor.json": serializeSettings(shrunkSettings),
        "pyproject.toml": shrunkPyproject,
        ".basedpyright/baseline.json": '{"files":{}}\n',
      }),
    );

    expect(evaluateLooseningGuard(ports, "/repo", shrunkSettings)).toEqual({
      status: "passed",
      count: 0,
    });
  });

  it("detects growing each of the four baselines, including multi-line arrays and duplicate type codes", () => {
    const grownSettings: PythonSettings = {
      ...BASE_SETTINGS,
      legacyModules: ["myapp.legacy", "myapp.extra_old"],
    };
    const grownPyproject = [
      "[tool.ruff]",
      'extend = ".numenor/ruff.toml"',
      "",
      "[tool.ruff.lint.extend-per-file-ignores]",
      '"myapp/legacy.py" = [',
      '  "F401",',
      '  "ANN001",',
      "]",
      "",
      "[tool.ruff.format]",
      'exclude = ["myapp/legacy.py", "myapp/messy.py"]',
      "",
      "[tool.basedpyright]",
      'extends = ".numenor/basedpyright.toml"',
      "",
    ].join("\n");
    const parsedTypes = JSON.parse(REAL_TYPE_BASELINE) as {
      files: Record<
        string,
        { code: string; range: { startColumn: number; endColumn: number; lineCount: number } }[]
      >;
    };
    const legacyEntries = parsedTypes.files["./myapp/legacy.py"] ?? [];
    parsedTypes.files["./myapp/legacy.py"] = [
      ...legacyEntries,
      {
        code: "reportUnusedImport",
        range: { startColumn: 1, endColumn: 5, lineCount: 1 },
      },
    ];
    parsedTypes.files["./myapp/fresh.py"] = [
      {
        code: "reportAssignmentType",
        range: { startColumn: 0, endColumn: 4, lineCount: 1 },
      },
    ];

    const { ports } = fakePorts({
      "numenor.json": serializeSettings(grownSettings),
      "pyproject.toml": grownPyproject,
      ".basedpyright/baseline.json": JSON.stringify(parsedTypes),
    });

    const result = evaluateLooseningGuard(ports, "/repo", grownSettings);

    expect(result).toEqual({
      status: "failed",
      baseBranch: "main",
      loosenings: [
        "architecture baseline: added myapp.extra_old",
        "format baseline: added myapp/messy.py",
        "lint baseline: added myapp/legacy.py ANN001",
        "type baseline: added myapp/fresh.py reportAssignmentType",
        "type baseline: added myapp/legacy.py reportUnusedImport (#3)",
      ],
    });
  });

  it("detects Ruff ignore, extend-ignore, per-file-ignores and dropped extend", () => {
    const pyproject = [
      "[tool.ruff]",
      'lint.ignore = ["E501"]',
      "",
      "[tool.ruff.lint]",
      'extend-ignore = ["ANN201"]',
      'per-file-ignores = { "myapp/**" = ["S101"] }',
      "",
      "[tool.ruff.lint.extend-per-file-ignores]",
      '"myapp/legacy.py" = ["F401"]',
      "",
      "[tool.ruff.format]",
      'exclude = ["myapp/legacy.py"]',
      "",
      "[tool.basedpyright]",
      'extends = ".numenor/basedpyright.toml"',
      "",
    ].join("\n");
    const { ports } = fakePorts(baseWorkingFiles({ "pyproject.toml": pyproject }));

    expect(evaluateLooseningGuard(ports, "/repo", BASE_SETTINGS)).toEqual({
      status: "failed",
      baseBranch: "main",
      loosenings: [
        'ruff config: added extend-ignore "ANN201"',
        'ruff config: added ignore "E501"',
        'ruff config: added per-file-ignores myapp/** "S101"',
        'ruff config: dropped extend ".numenor/ruff.toml"',
      ],
    });
  });

  it("detects basedpyright lowered rule severities, lowered typeCheckingMode, added ignore and dropped extends", () => {
    const pyproject = [
      "[tool.ruff]",
      'extend = ".numenor/ruff.toml"',
      "",
      "[tool.ruff.lint.extend-per-file-ignores]",
      '"myapp/legacy.py" = ["F401"]',
      "",
      "[tool.ruff.format]",
      'exclude = ["myapp/legacy.py"]',
      "",
      "[tool.basedpyright]",
      'typeCheckingMode = "standard"',
      'ignore = ["myapp/generated/**"]',
      'reportUnknownVariableType = "warning"',
      "reportMissingTypeStubs = false",
      "",
      "[[tool.basedpyright.executionEnvironments]]",
      'root = "myapp/adapters"',
      'reportReturnType = "none"',
      "",
    ].join("\n");
    const { ports } = fakePorts(baseWorkingFiles({ "pyproject.toml": pyproject }));

    expect(evaluateLooseningGuard(ports, "/repo", BASE_SETTINGS)).toEqual({
      status: "failed",
      baseBranch: "main",
      loosenings: [
        'basedpyright config: added ignore "myapp/generated/**"',
        'basedpyright config: dropped extends ".numenor/basedpyright.toml"',
        'basedpyright config: lowered reportMissingTypeStubs from "error" to "none"',
        'basedpyright config: lowered reportReturnType (myapp/adapters) from "error" to "none"',
        'basedpyright config: lowered reportUnknownVariableType from "error" to "warning"',
        'basedpyright config: lowered typeCheckingMode from "strict" to "standard"',
      ],
    });
  });

  it("detects changing pattern or package in numenor.json", () => {
    const changed = {
      ...BASE_SETTINGS,
      package: "otherapp",
      pattern: "light" as unknown as "hexagonal",
    };
    const { ports } = fakePorts(baseWorkingFiles({ "numenor.json": serializeSettings(changed) }));

    expect(evaluateLooseningGuard(ports, "/repo", changed)).toEqual({
      status: "failed",
      baseBranch: "main",
      loosenings: [
        'numenor.json: changed package from "myapp" to "otherapp"',
        'numenor.json: changed pattern from "hexagonal" to "light"',
      ],
    });
  });

  it("skips on the base branch (named or detached) and on an adoption branch, and errors on a missing base branch", () => {
    const onBase = fakePorts(baseWorkingFiles(), { branch: "main" });
    expect(evaluateLooseningGuard(onBase.ports, "/repo", BASE_SETTINGS)).toMatchObject({
      status: "skipped",
    });

    const detachedAtBase = fakePorts(baseWorkingFiles(), {
      branch: undefined,
      refs: { HEAD: "c-base", main: "c-base" },
    });
    expect(evaluateLooseningGuard(detachedAtBase.ports, "/repo", BASE_SETTINGS)).toMatchObject({
      status: "skipped",
    });

    const adoption = fakePorts(baseWorkingFiles(), {
      commits: { "c-base": { "README.md": "hello\n" } },
    });
    expect(evaluateLooseningGuard(adoption.ports, "/repo", BASE_SETTINGS)).toMatchObject({
      status: "skipped",
    });

    const missing = fakePorts(baseWorkingFiles(), {
      refs: { HEAD: "c-feat" },
    });
    const missingSettings: PythonSettings = { ...BASE_SETTINGS, baseBranch: "develop" };
    const missingResult = evaluateLooseningGuard(missing.ports, "/repo", missingSettings);
    expect(missingResult.status).toBe("error");
    if (missingResult.status === "error") {
      expect(missingResult.message).toContain("develop");
    }

    const remoteFallback = fakePorts(baseWorkingFiles(), {
      refs: { HEAD: "c-feat", "refs/remotes/origin/main": "c-base" },
    });
    expect(evaluateLooseningGuard(remoteFallback.ports, "/repo", BASE_SETTINGS)).toEqual({
      status: "passed",
      count: 0,
    });
  });

  it("computes an order-independent fingerprint and accepts only ADRs added on the branch", () => {
    const fpA = looseningFingerprint(["b", "a"]);
    const fpB = looseningFingerprint(["a", "b"]);
    expect(fpA).toMatch(/^[0-9a-f]{64}$/);
    expect(fpA).toBe(fpB);
    expect(looseningFingerprint(["a", "b", "c"])).not.toBe(fpA);

    const loosenedPyproject = `${BASE_PYPROJECT}\n[tool.ruff.lint]\nignore = ["F401"]\n`;
    const expectedLoosening = 'ruff config: added ignore "F401"';
    const fp = looseningFingerprint([expectedLoosening]);

    // An ADR that already existed at merge-base must NOT approve a loosening on this branch.
    const oldAdr = `# Old ADR\n\nNúmenor-loosening: ${fp}\n`;
    const withOldAdr = fakePorts(
      baseWorkingFiles({
        "pyproject.toml": loosenedPyproject,
        "docs/adr/0001-loosen-old.md": oldAdr,
      }),
      {
        commits: {
          "c-base": {
            "numenor.json": serializeSettings(BASE_SETTINGS),
            "pyproject.toml": BASE_PYPROJECT,
            ".basedpyright/baseline.json": REAL_TYPE_BASELINE,
            "docs/adr/0001-loosen-old.md": "# Old ADR without fingerprint\n",
          },
        },
      },
    );
    expect(evaluateLooseningGuard(withOldAdr.ports, "/repo", BASE_SETTINGS).status).toBe("failed");

    // Running approve-loosening writes docs/adr/0002-loosen-<slug>.md and then the guard passes.
    const approval = runCli(
      ["approve-loosening", "--reason", "Generated client imports unused symbols"],
      "0.0.0",
      "/repo",
      withOldAdr.ports,
    );
    expect(approval.exitCode).toBe(0);
    expect(
      withOldAdr.fs.exists("/repo/docs/adr/0002-loosen-generated-client-imports-unused-symbols.md"),
    ).toBe(true);
    const adrText = withOldAdr.fs.readText(
      "/repo/docs/adr/0002-loosen-generated-client-imports-unused-symbols.md",
    );
    expect(adrText).toContain("Generated client imports unused symbols");
    expect(adrText).toContain(expectedLoosening);
    expect(adrText).toContain(`Númenor-loosening: ${fp}`);

    expect(evaluateLooseningGuard(withOldAdr.ports, "/repo", BASE_SETTINGS)).toEqual({
      status: "passed",
      approvedBy: "docs/adr/0002-loosen-generated-client-imports-unused-symbols.md",
      count: 1,
    });
  });

  it("detects loosenings in standalone ruff.toml and pyrightconfig.json, and accepts NFD ADR lines", () => {
    const baseFiles = {
      "numenor.json": serializeSettings(BASE_SETTINGS),
      "pyproject.toml": '[project]\nname = "myapp"\nrequires-python = ">=3.12"\n',
      "ruff.toml": [
        'extend = ".numenor/ruff.toml"',
        "",
        "[lint.extend-per-file-ignores]",
        '"myapp/legacy.py" = ["F401"]',
        "",
      ].join("\n"),
      "pyrightconfig.json": `${JSON.stringify({ extends: ".numenor/basedpyright.toml" }, null, 2)}\n`,
      ".basedpyright/baseline.json": REAL_TYPE_BASELINE,
    };
    const currentFiles = {
      ...baseFiles,
      "ruff.toml": [
        'extend = ".numenor/ruff.toml"',
        "",
        "[lint]",
        'ignore = ["E501"]',
        "",
        "[lint.extend-per-file-ignores]",
        '"myapp/legacy.py" = ["F401"]',
        "",
      ].join("\n"),
      "pyrightconfig.json": `${JSON.stringify(
        { extends: ".numenor/basedpyright.toml", reportReturnType: "warning" },
        null,
        2,
      )}\n`,
    };
    const expected = [
      'basedpyright config: lowered reportReturnType from "error" to "warning"',
      'ruff config: added ignore "E501"',
    ];
    const { ports, fs } = fakePorts(currentFiles, { commits: { "c-base": baseFiles } });

    expect(evaluateLooseningGuard(ports, "/repo", BASE_SETTINGS)).toEqual({
      status: "failed",
      baseBranch: "main",
      loosenings: expected,
    });

    const nfdHeader = "Nu\u0301menor-loosening";
    fs.writeText(
      "/repo/docs/adr/0001-loosen-standalone.md",
      `# Loosen\n\n${nfdHeader}: ${looseningFingerprint(expected)}\n`,
    );
    expect(evaluateLooseningGuard(ports, "/repo", BASE_SETTINGS)).toEqual({
      status: "passed",
      approvedBy: "docs/adr/0001-loosen-standalone.md",
      count: 2,
    });

    fs.writeText(
      "/repo/numenor.json",
      JSON.stringify({ package: "myapp", legacyModules: [] }, null, 2),
    );
    const badSettings = runCli(["approve-loosening", "--reason", "test"], "0.0.0", "/repo", ports);
    expect(badSettings.exitCode).toBe(1);
    expect(badSettings.stderr).toContain("baseBranch");
  });
});

describe("upgrade-only branches", () => {
  const readme = (version: string) =>
    `# Númenor\n\nThis folder is managed by Númenor ${version}. Do not edit it.\n`;
  const grown: PythonSettings = {
    ...BASE_SETTINGS,
    legacyModules: ["myapp.legacy", "myapp.extra_old"],
  };
  const baseCommit = {
    "numenor.json": serializeSettings(BASE_SETTINGS),
    "pyproject.toml": BASE_PYPROJECT,
    ".basedpyright/baseline.json": REAL_TYPE_BASELINE,
    ".numenor/README.md": readme("0.1.0"),
  };

  function evaluate(version: string, changedFiles: readonly string[]) {
    const { ports } = fakePorts(
      baseWorkingFiles({
        "numenor.json": serializeSettings(grown),
        ".numenor/README.md": readme(version),
      }),
      { commits: { "c-base": baseCommit }, changedFiles },
    );
    return evaluateLooseningGuard(ports, "/repo", grown);
  }

  it("does not count baseline growth when the kit version changed and only allowed files changed", () => {
    expect(
      evaluate("0.2.0", [
        ".numenor/README.md",
        ".numenor/ruff.toml",
        "numenor.json",
        "pyproject.toml",
        "uv.lock",
        "package.json",
        "package-lock.json",
        ".basedpyright/baseline.json",
      ]),
    ).toEqual({ status: "passed", count: 0 });
  });

  it("counts baseline growth when a source file changed too, and reports the mixed upgrade", () => {
    expect(evaluate("0.2.0", [".numenor/README.md", "numenor.json", "myapp/new.py"])).toEqual({
      status: "failed",
      baseBranch: "main",
      loosenings: ["architecture baseline: added myapp.extra_old"],
      mixedUpgrade: {
        fromVersion: "0.1.0",
        toVersion: "0.2.0",
        otherFiles: ["myapp/new.py"],
      },
    });
  });

  it("sorts non-upgrade files and accepts a pre-existing approval on a mixed branch", () => {
    const expectedLoosenings = ["architecture baseline: added myapp.extra_old"];
    const result = evaluate("0.2.0", [
      ".numenor/README.md",
      "numenor.json",
      "myapp/z.py",
      "myapp/a.py",
      "myapp/m.py",
      "myapp/b.py",
    ]);
    expect(result).toEqual({
      status: "failed",
      baseBranch: "main",
      loosenings: expectedLoosenings,
      mixedUpgrade: {
        fromVersion: "0.1.0",
        toVersion: "0.2.0",
        otherFiles: ["myapp/a.py", "myapp/b.py", "myapp/m.py", "myapp/z.py"],
      },
    });

    const adr = `# Loosen\n\nNúmenor-loosening: ${looseningFingerprint(expectedLoosenings)}\n`;
    const { ports } = fakePorts(
      baseWorkingFiles({
        "numenor.json": serializeSettings(grown),
        ".numenor/README.md": readme("0.2.0"),
        "docs/adr/0001-loosen-mixed.md": adr,
      }),
      {
        commits: { "c-base": baseCommit },
        changedFiles: [".numenor/README.md", "numenor.json", "myapp/new.py"],
      },
    );
    expect(evaluateLooseningGuard(ports, "/repo", grown)).toEqual({
      status: "passed",
      approvedBy: "docs/adr/0001-loosen-mixed.md",
      count: 1,
    });
  });

  it("counts baseline growth when the kit version did not change", () => {
    const result = evaluate("0.1.0", ["numenor.json"]);
    expect(result).toEqual({
      status: "failed",
      baseBranch: "main",
      loosenings: ["architecture baseline: added myapp.extra_old"],
    });
  });
});

describe("formatLooseningFailure", () => {
  it("keeps the standard text when the branch is not a mixed upgrade", () => {
    expect(
      formatLooseningFailure("loosening guard", {
        status: "failed",
        baseBranch: "main",
        loosenings: ["kit file: changed .numenor/tsconfig.json"],
      }),
    ).toEqual([
      'loosening guard: FAILED. Standards were loosened compared with base branch "main":',
      "  kit file: changed .numenor/tsconfig.json",
      'Undo the loosening (only a human approves deliberate loosenings with `numenor approve-loosening --reason "<why>"`).',
    ]);
  });

  it("explains a mixed upgrade with only .numenor/ edits without undo advice", () => {
    expect(
      formatLooseningFailure("loosening guard", {
        status: "failed",
        baseBranch: "main",
        loosenings: [
          "kit file: changed .numenor/README.md",
          "kit file: changed .numenor/eslint.config.js",
          "kit file: changed .numenor/versions.json",
        ],
        mixedUpgrade: {
          fromVersion: "0.4.0",
          toVersion: "0.5.0",
          otherFiles: ["src/core/a.ts"],
        },
      }),
    ).toEqual([
      'loosening guard: FAILED. This branch upgrades Númenor from 0.4.0 to 0.5.0 compared with base branch "main" and also changes another file: src/core/a.ts.',
      "Put the upgrade on a branch of its own, merge it first, then bring this branch up to date.",
      "  .numenor/: 3 files changed",
    ]);
  });

  it("names the first three non-upgrade files, counts the rest, and keeps undo advice for non-.numenor/ loosenings", () => {
    expect(
      formatLooseningFailure("loosening guard", {
        status: "failed",
        baseBranch: "main",
        loosenings: [
          "kit file: changed .numenor/README.md",
          'suppression: added src/a.ts "// @ts-ignore"',
        ],
        mixedUpgrade: {
          fromVersion: "0.4.0",
          toVersion: "0.5.0",
          otherFiles: ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "src/e.ts"],
        },
      }),
    ).toEqual([
      'loosening guard: FAILED. This branch upgrades Númenor from 0.4.0 to 0.5.0 compared with base branch "main" and also changes other files: src/a.ts, src/b.ts, src/c.ts, and 2 more.',
      "Put the upgrade on a branch of its own, merge it first, then bring this branch up to date.",
      "  .numenor/: 1 file changed",
      '  suppression: added src/a.ts "// @ts-ignore"',
      'Undo the other loosening (only a human approves deliberate loosenings with `numenor approve-loosening --reason "<why>"`).',
    ]);
  });

  it("omits the .numenor/ line when no .numenor/ loosening entries exist (Python)", () => {
    expect(
      formatLooseningFailure("loosening guard", {
        status: "failed",
        baseBranch: "main",
        loosenings: ["lint baseline: added myapp/legacy.py F401"],
        mixedUpgrade: {
          fromVersion: "0.1.0",
          toVersion: "0.2.0",
          otherFiles: ["myapp/a.py", "myapp/b.py", "myapp/c.py"],
        },
      }),
    ).toEqual([
      'loosening guard: FAILED. This branch upgrades Númenor from 0.1.0 to 0.2.0 compared with base branch "main" and also changes other files: myapp/a.py, myapp/b.py, myapp/c.py.',
      "Put the upgrade on a branch of its own, merge it first, then bring this branch up to date.",
      "  lint baseline: added myapp/legacy.py F401",
      'Undo the loosening (only a human approves deliberate loosenings with `numenor approve-loosening --reason "<why>"`).',
    ]);
  });
});

describe("suppression comments", () => {
  const BASE_PY = "x = 1  # noqa: E501\ny = 2\n";

  function evaluate(current: string, base: string | null = BASE_PY, file = "myapp/a.py") {
    const { ports } = fakePorts(baseWorkingFiles({ [file]: current }), {
      changedFiles: [file],
      commits: {
        "c-base": {
          "numenor.json": serializeSettings(BASE_SETTINGS),
          "pyproject.toml": BASE_PYPROJECT,
          ".basedpyright/baseline.json": REAL_TYPE_BASELINE,
          ...(base === null ? {} : { [file]: base }),
        },
      },
    });
    return evaluateLooseningGuard(ports, "/repo", BASE_SETTINGS);
  }

  it("fails on each recognised form added", () => {
    const forms = [
      "# noqa",
      "# noqa: E501, F401",
      "# ruff: noqa: E501",
      "# ruff: ignore[E501]",
      "# type: ignore",
      "# type: ignore[assignment]",
      "# pyright: ignore",
      "# pyright: ignore[reportAny]",
    ];
    for (const form of forms) {
      const result = evaluate(`${BASE_PY}z = 3  ${form}\n`);
      expect(result).toMatchObject({
        status: "failed",
        loosenings: [`suppression: added myapp/a.py ${JSON.stringify(form)}`],
      });
    }
  });

  it("ignores a moved suppression and a removed one, and numbers duplicates", () => {
    expect(evaluate("y = 2\nx = 1  # noqa: E501\n")).toMatchObject({ status: "passed", count: 0 });
    expect(evaluate("y = 2\n")).toMatchObject({ status: "passed", count: 0 });
    expect(evaluate(`${BASE_PY}x = 1  # noqa: E501\n`)).toMatchObject({
      status: "failed",
      loosenings: ['suppression: added myapp/a.py "# noqa: E501" (#2)'],
    });
  });

  it("counts a new file, ignores non-Python files, and passes once approved", () => {
    expect(evaluate("a = 1  # type: ignore\n", null)).toMatchObject({ status: "failed" });
    expect(evaluate("# noqa\n", null, "README.md")).toMatchObject({ status: "passed" });
    const loosenings = ['suppression: added myapp/a.py "# noqa"'];
    const adr = `Númenor-loosening: ${looseningFingerprint(loosenings)}\n`;
    const { ports } = fakePorts(
      baseWorkingFiles({ "myapp/a.py": "x = 1  # noqa\n", "docs/adr/0001-loosen-x.md": adr }),
      { changedFiles: ["myapp/a.py"] },
    );
    expect(evaluateLooseningGuard(ports, "/repo", BASE_SETTINGS)).toMatchObject({
      status: "passed",
      approvedBy: "docs/adr/0001-loosen-x.md",
    });
  });
});
