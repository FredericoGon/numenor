import { type LanguageSettings } from "../../settings.ts";

/** `numenor.json` of a TypeScript project: no package; the layers are always under `src/`. */
export interface TypescriptSettings extends LanguageSettings {
  readonly language: "typescript";
  /** Paths, relative to the project folder, of the files that sit outside the layers. */
  readonly legacyModules: readonly string[];
}

const PRETTIER_WIDTH = 100;

/** Pretty-printed like Prettier does, so `prettier --check` accepts the file: short arrays on one line. */
export function serializeTypescriptSettings(settings: TypescriptSettings): string {
  const text = JSON.stringify(settings, null, 2);
  const inline = `  "legacyModules": ${JSON.stringify(settings.legacyModules).replaceAll('","', '", "')}`;
  const expanded = /^ {2}"legacyModules": \[[^\]]*\]/m;
  return `${inline.length < PRETTIER_WIDTH ? text.replace(expanded, inline) : text}\n`;
}
