import { readFileSync } from "node:fs";
import type { PythonKit } from "../core/ports.ts";

function kitText(path: string): string {
  return readFileSync(new URL(`../../kit/${path}`, import.meta.url), "utf8");
}

export function readPythonKit(): PythonKit {
  const versions = JSON.parse(kitText("python/versions.json")) as Record<string, string>;
  return {
    ruffToml: kitText("python/ruff.toml"),
    basedpyrightToml: kitText("python/basedpyright.toml"),
    versions,
  };
}
