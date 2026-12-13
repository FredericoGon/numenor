import { readFileSync } from "node:fs";
import type { PythonKit, TypescriptKit } from "../core/ports.ts";

const PYTHON_PAGES = ["principles.md", "python.md", "architecture/hexagonal.md"];
const TYPESCRIPT_PAGES = ["principles.md", "typescript.md", "architecture/hexagonal.md"];

function pagesOf(names: readonly string[]): Record<string, string> {
  return Object.fromEntries(names.map((page) => [page, kitText(`pages/${page}`)] as const));
}

function kitText(path: string): string {
  return readFileSync(new URL(`../../kit/${path}`, import.meta.url), "utf8");
}

export function readPythonKit(): PythonKit {
  const versions = JSON.parse(kitText("python/versions.json")) as Record<string, string>;
  return {
    ruffToml: kitText("python/ruff.toml"),
    basedpyrightToml: kitText("python/basedpyright.toml"),
    versions,
    pages: pagesOf(PYTHON_PAGES),
    guidanceSection: kitText("guidance-section.md"),
    standardsLinkBlock: kitText("standards-link-block.md"),
  };
}

export function readTypescriptKit(): TypescriptKit {
  const versions = JSON.parse(kitText("typescript/versions.json")) as Record<string, string>;
  return {
    eslintConfig: kitText("typescript/eslint.config.js"),
    tsconfig: kitText("typescript/tsconfig.json"),
    prettierConfig: kitText("typescript/prettier.config.js"),
    pages: pagesOf(TYPESCRIPT_PAGES),
    guidanceSection: kitText("guidance-section.md"),
    standardsLinkBlock: kitText("typescript/standards-link-block.md"),
    versions,
  };
}
