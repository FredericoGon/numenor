export interface Settings {
  readonly version: 1;
  readonly language: "python";
  readonly pattern: "hexagonal";
  readonly package: string;
  readonly packageRoot: "." | "src";
  readonly baseBranch: string;
  /** Full dotted names of the modules that sit outside the layers. */
  readonly legacyModules: readonly string[];
}

/** `numenor.json` of a TypeScript project: no package; the layers are always under `src/`. */
export interface TypescriptSettings {
  readonly version: 1;
  readonly language: "typescript";
  readonly pattern: "hexagonal";
  readonly baseBranch: string;
  /** Paths, relative to the project folder, of the files that sit outside the layers. */
  readonly legacyModules: readonly string[];
}

const PRETTIER_WIDTH = 100;

/** Pretty-printed like Prettier does, so `prettier --check` accepts the file: short arrays on one line. */
function prettierJson(settings: TypescriptSettings): string {
  const text = JSON.stringify(settings, null, 2);
  const inline = `  "legacyModules": ${JSON.stringify(settings.legacyModules).replaceAll('","', '", "')}`;
  const expanded = /^ {2}"legacyModules": \[[^\]]*\]/m;
  return inline.length < PRETTIER_WIDTH ? text.replace(expanded, inline) : text;
}

export function serializeSettings(settings: Settings | TypescriptSettings): string {
  const text =
    settings.language === "typescript" ? prettierJson(settings) : JSON.stringify(settings, null, 2);
  return `${text}\n`;
}
