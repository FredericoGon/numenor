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

export function serializeSettings(settings: Settings): string {
  return `${JSON.stringify(settings, null, 2)}\n`;
}
