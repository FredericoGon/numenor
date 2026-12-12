import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("..", import.meta.url).pathname;

function numenor(...args: string[]) {
  const run = spawnSync(process.execPath, ["src/entrypoints/cli.ts", ...args], {
    cwd: root,
    encoding: "utf8",
  });
  return { code: run.status, out: run.stdout, err: run.stderr };
}

describe("numenor CLI", () => {
  it("prints the package version", () => {
    const pkg = JSON.parse(readFileSync(`${root}package.json`, "utf8")) as { version: string };
    expect(numenor("--version")).toMatchObject({ code: 0, out: `${pkg.version}\n` });
  });

  it("lists every command on --help", () => {
    const { code, out } = numenor("--help");
    expect(code).toBe(0);
    expect(out).toContain("upgrade");
    expect(out).toContain("approve-loosening");
    expect(out).not.toContain("not yet available");
  });

  it("exits 1 with usage on an unknown command", () => {
    const { code, err } = numenor("frobnicate");
    expect(code).toBe(1);
    expect(err).toContain("unknown command: frobnicate");
    expect(err).toContain("Usage: numenor");
  });

  it("exits 1 with usage when no command is given", () => {
    const { code, err } = numenor();
    expect(code).toBe(1);
    expect(err).toContain("Usage: numenor");
  });

  it("exits 1 for upgrade in a project that has not adopted the kit", () => {
    expect(numenor("upgrade")).toMatchObject({ code: 1 });
  });
});
