import { javaLanguage } from "./java/index.ts";
import type { JavaSettings } from "./java/settings.ts";
import type { LanguageRegistry } from "./language.ts";
import { pythonLanguage } from "./python/index.ts";
import type { PythonSettings } from "./python/settings.ts";
import { typescriptLanguage } from "./typescript/index.ts";
import type { TypescriptSettings } from "./typescript/settings.ts";

/** The settings of a project, whichever its language: discriminated by `language`. */
export type Settings = PythonSettings | TypescriptSettings | JavaSettings;

/** The languages the kit supports. A new language is one directory and one line here. */
export const LANGUAGES: LanguageRegistry = {
  python: pythonLanguage,
  typescript: typescriptLanguage,
  java: javaLanguage,
};
