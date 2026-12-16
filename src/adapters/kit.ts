import { readFileSync } from "node:fs";
import type { Kit } from "../core/ports.ts";
import type { JavaKit } from "../core/languages/java/kit.ts";
import type { PythonKit } from "../core/languages/python/kit.ts";
import type { TypescriptKit } from "../core/languages/typescript/kit.ts";

const PYTHON_PAGES = ["principles.md", "python.md", "architecture/hexagonal.md"];
const TYPESCRIPT_PAGES = ["principles.md", "typescript.md", "architecture/hexagonal.md"];
const JAVA_PAGES = ["principles.md", "java.md", "architecture/hexagonal.md"];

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

export function readJavaKit(): JavaKit {
  const versions = JSON.parse(kitText("java/versions.json")) as Record<string, string>;
  return {
    checkstyleXml: kitText("java/checkstyle.xml"),
    errorProneArgs: kitText("java/error-prone.args"),
    pomProfileXml: kitText("java/pom-profile.xml"),
    pages: pagesOf(JAVA_PAGES),
    guidanceSection: kitText("guidance-section.md"),
    standardsLinkBlock: kitText("java/standards-link-block.md"),
    versions,
  };
}

const KIT_READERS: Readonly<Record<string, () => Kit>> = {
  python: readPythonKit,
  typescript: readTypescriptKit,
  java: readJavaKit,
};

/** The kit of the language with this registry key. */
export function readKit(language: string): Kit {
  const read = Object.hasOwn(KIT_READERS, language) ? KIT_READERS[language] : undefined;
  if (read === undefined) throw new Error(`the kit has no presets for "${language}"`);
  return read();
}
