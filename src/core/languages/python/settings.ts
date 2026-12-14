import type { LanguageSettings } from "../../settings.ts";

export interface PythonSettings extends LanguageSettings {
  readonly language: "python";
  readonly package: string;
  readonly packageRoot: "." | "src";
  /** Full dotted names of the modules that sit outside the layers. */
  readonly legacyModules: readonly string[];
}
