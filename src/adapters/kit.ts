import { readFileSync } from "node:fs";
import type { PythonKit } from "../core/ports.ts";

const PAGES = ["principles.md", "python.md", "architecture/hexagonal.md"];

function kitText(path: string): string {
  return readFileSync(new URL(`../../kit/${path}`, import.meta.url), "utf8");
}

export function readPythonKit(): PythonKit {
  const versions = JSON.parse(kitText("python/versions.json")) as Record<string, string>;
  return {
    ruffToml: kitText("python/ruff.toml"),
    basedpyrightToml: kitText("python/basedpyright.toml"),
    versions,
    pages: Object.fromEntries(PAGES.map((page) => [page, kitText(`pages/${page}`)] as const)),
    guidanceSection: kitText("guidance-section.md"),
    standardsLinkBlock: kitText("standards-link-block.md"),
  };
}
