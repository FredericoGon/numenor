/** What every language's `numenor.json` holds; each language adds its own fields. */
export interface LanguageSettings {
  readonly version: 1;
  /** The key of the language in the registry. */
  readonly language: string;
  readonly pattern: "hexagonal";
  readonly baseBranch: string;
  /** What sits outside the layers: dotted module names or file paths, as the language defines. */
  readonly legacyModules: readonly string[];
}

/** True when `parsed` is an object with the fields every language's settings share. */
export function hasCommonSettings(parsed: unknown): parsed is Record<string, unknown> {
  return (
    typeof parsed === "object" &&
    parsed !== null &&
    !Array.isArray(parsed) &&
    "baseBranch" in parsed &&
    typeof parsed.baseBranch === "string" &&
    parsed.baseBranch.trim() !== "" &&
    "legacyModules" in parsed &&
    Array.isArray(parsed.legacyModules)
  );
}

export const INCOMPLETE_SETTINGS =
  "numenor.json is missing `package`, `baseBranch` or `legacyModules`";

/** The plain form of `numenor.json`; a language that needs another layout formats it itself. */
export function serializeSettings(settings: LanguageSettings): string {
  return `${JSON.stringify(settings, null, 2)}\n`;
}
