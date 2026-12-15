import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { generateNumenorDir } from "../src/core/languages/python/kit-files.ts";
import {
  checkModulePlacement,
  findLegacyModules,
  parseImportLinterOutput,
} from "../src/core/languages/python/placement.ts";
import type { PythonKit } from "../src/core/languages/python/kit.ts";
import type { FileSystem } from "../src/core/ports.ts";
import type { PythonSettings } from "../src/core/languages/python/settings.ts";

const here = new URL(".", import.meta.url).pathname;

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

const dummyKit: PythonKit = {
  ruffToml: "",
  basedpyrightToml: "",
  versions: { ruff: "0.17.7" },
  pages: {},
  guidanceSection: "",
  standardsLinkBlock: "",
};

describe("module placement in core", () => {
  it("finds every Python module and package outside the layers, respecting exclusions", () => {
    const fs = memoryFs("/repo", {
      "top.py": "",
      "helpers/__init__.py": "",
      "helpers/sub.py": "",
      "myapp/__init__.py": "",
      "myapp/__main__.py": "",
      "myapp/legacy.py": "",
      "myapp/oldpkg/__init__.py": "",
      "myapp/oldpkg/inner.py": "",
      "myapp/core/__init__.py": "",
      "myapp/core/domain.py": "",
      "myapp/adapters/__init__.py": "",
      "myapp/adapters/db.py": "",
      "myapp/entrypoints/__init__.py": "",
      "myapp/entrypoints/cli.py": "",
      "tests/test_top.py": "",
      ".venv/lib/python3.14/site.py": "",
      ".numenor/extra.py": "",
      "node_modules/pkg/tool.py": "",
    });

    expect(findLegacyModules(fs, "/repo", { package: "myapp", packageRoot: "." })).toEqual([
      "helpers",
      "helpers.sub",
      "myapp.legacy",
      "myapp.oldpkg",
      "myapp.oldpkg.inner",
      "top",
    ]);
  });

  it("strips src/ for modules under src/ when packageRoot is src", () => {
    const fs = memoryFs("/repo", {
      "manage.py": "",
      "src/tool/__init__.py": "",
      "src/tool/run.py": "",
      "src/myapp/__init__.py": "",
      "src/myapp/__main__.py": "",
      "src/myapp/old.py": "",
      "src/myapp/core/model.py": "",
      "tests/test_model.py": "",
    });

    expect(findLegacyModules(fs, "/repo", { package: "myapp", packageRoot: "src" })).toEqual([
      "manage",
      "myapp.old",
      "tool",
      "tool.run",
    ]);
  });

  it("reports unlisted new modules and stale missing legacy modules", () => {
    const fs = memoryFs("/repo", {
      "kept.py": "",
      "brand_new.py": "",
      "myapp/__init__.py": "",
      "myapp/adapters/moved.py": "",
    });

    const placement = checkModulePlacement(fs, "/repo", {
      package: "myapp",
      packageRoot: ".",
      legacyModules: ["kept", "myapp.moved"],
    });

    expect(placement).toEqual({
      unlisted: ["brand_new"],
      stale: ["myapp.moved"],
    });
  });

  it("generates importlinter.toml forbidding legacy modules and all seven I/O libraries in core", () => {
    const settings: PythonSettings = {
      version: 1,
      language: "python",
      pattern: "hexagonal",
      package: "myapp",
      packageRoot: ".",
      baseBranch: "main",
      legacyModules: ["helpers", "helpers.sub", "myapp.oldpkg", "myapp.oldpkg.inner", "top"],
    };

    const config = generateNumenorDir("0.0.0", dummyKit, settings)[".numenor/importlinter.toml"];

    expect(config).toContain('layers = ["myapp.entrypoints", "myapp.adapters", "myapp.core"]');
    expect(config).toContain(
      'forbidden_modules = ["helpers", "myapp.oldpkg", "top", "subprocess", "socket", "http", "urllib", "requests", "httpx", "aiohttp"]',
    );
    expect(config).toContain('source_modules = ["myapp.adapters"]');
    expect(config).toContain('forbidden_modules = ["myapp.entrypoints"]');
  });

  it("parses real kept import-linter output from captured fixtures", () => {
    const record = JSON.parse(readFileSync(join(here, "fixtures/captured/arch.json"), "utf8")) as {
      steps: { command: string; stdout: string }[];
    };
    const step = record.steps.find((s) => s.command.includes("lint-imports"));
    expect(step).toBeDefined();

    const parsed = parseImportLinterOutput(step?.stdout ?? "");

    expect(parsed).toEqual({
      keptContracts: [
        "Layers: entrypoints, then adapters, then core",
        "Core imports no legacy module and no I/O library",
        "Adapters do not import entrypoints",
      ],
      brokenContracts: [],
    });
  });

  it("parses real broken forbidden-contract output for legacy modules and requests", () => {
    const legacyRecord = JSON.parse(
      readFileSync(join(here, "fixtures/captured/arch.core-imports-legacy.json"), "utf8"),
    ) as { steps: { command: string; stdout: string }[] };
    const legacyOut =
      legacyRecord.steps.find((s) => s.command.includes("lint-imports"))?.stdout ?? "";

    expect(parseImportLinterOutput(legacyOut)).toEqual({
      keptContracts: [
        "Layers: entrypoints, then adapters, then core",
        "Adapters do not import entrypoints",
      ],
      brokenContracts: [
        {
          name: "Core imports no legacy module and no I/O library",
          violations: [
            {
              importer: "myapp.core",
              imported: "legacy_pkg",
              chains: ["myapp.core.domain -> legacy_pkg (l.1)"],
            },
            {
              importer: "myapp.core",
              imported: "myapp.old_util",
              chains: ["myapp.core.domain -> myapp.old_util (l.2)"],
            },
            {
              importer: "myapp.core",
              imported: "run_task",
              chains: ["myapp.core.domain -> run_task (l.3)"],
            },
          ],
        },
      ],
    });

    const requestsRecord = JSON.parse(
      readFileSync(join(here, "fixtures/captured/arch.core-imports-requests.json"), "utf8"),
    ) as { steps: { command: string; stdout: string }[] };
    const requestsOut =
      requestsRecord.steps.find((s) => s.command.includes("lint-imports"))?.stdout ?? "";

    expect(parseImportLinterOutput(requestsOut)).toEqual({
      keptContracts: [
        "Layers: entrypoints, then adapters, then core",
        "Adapters do not import entrypoints",
      ],
      brokenContracts: [
        {
          name: "Core imports no legacy module and no I/O library",
          violations: [
            {
              importer: "myapp.core",
              imported: "requests",
              chains: ["myapp.core.domain -> requests (l.1)"],
            },
          ],
        },
      ],
    });
  });

  it("parses real broken layers and adapter-to-entrypoint contract output", () => {
    const record = JSON.parse(
      readFileSync(join(here, "fixtures/captured/arch.adapters-imports-entrypoints.json"), "utf8"),
    ) as { steps: { command: string; stdout: string }[] };
    const stdout = record.steps.find((s) => s.command.includes("lint-imports"))?.stdout ?? "";

    expect(parseImportLinterOutput(stdout)).toEqual({
      keptContracts: ["Core imports no legacy module and no I/O library"],
      brokenContracts: [
        {
          name: "Layers: entrypoints, then adapters, then core",
          violations: [
            {
              importer: "myapp.adapters",
              imported: "myapp.entrypoints",
              chains: ["myapp.adapters.bad_adapter -> myapp.entrypoints.cli (l.1)"],
            },
          ],
        },
        {
          name: "Adapters do not import entrypoints",
          violations: [
            {
              importer: "myapp.adapters",
              imported: "myapp.entrypoints",
              chains: ["myapp.adapters.bad_adapter -> myapp.entrypoints.cli (l.1)"],
            },
          ],
        },
      ],
    });
  });

  it("parses real missing-module error output from import-linter", () => {
    const record = JSON.parse(
      readFileSync(join(here, "fixtures/captured/arch.moved-to-adapters.json"), "utf8"),
    ) as { steps: { command: string; stdout: string }[] };
    const stdout = record.steps.find((s) => s.command.includes("lint-imports"))?.stdout ?? "";

    expect(parseImportLinterOutput(stdout)).toEqual({
      keptContracts: [],
      brokenContracts: [],
      error: "Module 'myapp.old_util' does not exist.",
    });
  });
});
