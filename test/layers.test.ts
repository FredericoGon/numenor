import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const root = new URL("..", import.meta.url).pathname;
const temps: string[] = [];

function cruise(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "numenor-layers-"));
  temps.push(dir);
  cpSync(join(root, ".dependency-cruiser.cjs"), join(dir, ".dependency-cruiser.cjs"));
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { module: "nodenext", allowImportingTsExtensions: true, noEmit: true },
    }),
  );
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  const bin = join(root, "node_modules/.bin/depcruise");
  const run = spawnSync(bin, ["src", "--config", ".dependency-cruiser.cjs"], {
    cwd: dir,
    encoding: "utf8",
  });
  return { code: run.status, out: run.stdout + run.stderr };
}

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("layer rules", () => {
  it("accepts a core file that imports nothing outside core", () => {
    const result = cruise({
      "src/core/a.ts": 'import { b } from "./b.ts"; export const a = b;',
      "src/core/b.ts": "export const b = 1;",
    });
    expect(result.code).toBe(0);
  });

  it.each(["fs", "node:fs", "child_process", "net", "http", "https"])(
    "rejects a core file importing %s",
    (mod) => {
      const result = cruise({ "src/core/a.ts": `import * as io from "${mod}"; export { io };` });
      expect(result.code).not.toBe(0);
      expect(result.out).toContain("core-not-to-node-io");
    },
  );

  it("rejects a core file importing an adapter", () => {
    const result = cruise({
      "src/core/a.ts": 'import { x } from "../adapters/x.ts"; export { x };',
      "src/adapters/x.ts": "export const x = 1;",
    });
    expect(result.code).not.toBe(0);
    expect(result.out).toContain("core-not-to-outer-layers");
  });

  it("rejects an adapter importing an entrypoint", () => {
    const result = cruise({
      "src/adapters/x.ts": 'import { y } from "../entrypoints/y.ts"; export { y };',
      "src/entrypoints/y.ts": "export const y = 1;",
    });
    expect(result.code).not.toBe(0);
    expect(result.out).toContain("adapters-not-to-entrypoints");
  });

  it("rejects the engine importing a language's directory", () => {
    const result = cruise({
      "src/core/engine.ts": 'import { x } from "./languages/a/x.ts"; export { x };',
      "src/core/languages/a/x.ts": "export const x = 1;",
    });
    expect(result.code).not.toBe(0);
    expect(result.out).toContain("engine-not-to-a-language");
  });

  it("rejects one language importing another", () => {
    const result = cruise({
      "src/core/languages/a/x.ts": 'import { y } from "../b/y.ts"; export { y };',
      "src/core/languages/b/y.ts": "export const y = 1;",
    });
    expect(result.code).not.toBe(0);
    expect(result.out).toContain("languages-independent");
  });

  it("accepts a language importing the engine and its own files, and the registry the languages", () => {
    const result = cruise({
      "src/core/languages/a/x.ts":
        'import { e } from "../../engine.ts"; import { z } from "./z.ts"; export const x = e + z;',
      "src/core/languages/a/z.ts": "export const z = 1;",
      "src/core/engine.ts": "export const e = 1;",
      "src/core/languages/registry.ts": 'import { x } from "./a/x.ts"; export { x };',
    });
    expect(result.code).toBe(0);
  });
});
