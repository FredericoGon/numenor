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
});
