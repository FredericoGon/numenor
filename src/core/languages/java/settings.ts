import { hasCommonSettings, INCOMPLETE_SETTINGS, type LanguageSettings } from "../../settings.ts";

/** `numenor.json` of a Java project. */
export interface JavaSettings extends LanguageSettings {
  readonly language: "java";
  /** Base Java package under which `core`, `adapters` and `entrypoints` sit (e.g. `com.myapp`). */
  readonly package: string;
  readonly buildTool: "maven";
  /** Paths, relative to the project folder, of `.java` source files outside the layers. */
  readonly legacyModules: readonly string[];
}

const JAVA_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

const JAVA_KEYWORDS = new Set([
  "_",
  "abstract",
  "assert",
  "boolean",
  "break",
  "byte",
  "case",
  "catch",
  "char",
  "class",
  "const",
  "continue",
  "default",
  "do",
  "double",
  "else",
  "enum",
  "extends",
  "false",
  "final",
  "finally",
  "float",
  "for",
  "goto",
  "if",
  "implements",
  "import",
  "instanceof",
  "int",
  "interface",
  "long",
  "native",
  "new",
  "null",
  "package",
  "private",
  "protected",
  "public",
  "return",
  "short",
  "static",
  "strictfp",
  "super",
  "switch",
  "synchronized",
  "this",
  "throw",
  "throws",
  "transient",
  "true",
  "try",
  "void",
  "volatile",
  "while",
]);

/** Whether `name` is a valid dot-separated Java package name. */
export function isValidJavaPackage(name: string): boolean {
  if (name === "") return false;
  const segments = name.split(".");
  return segments.every((segment) => JAVA_IDENTIFIER.test(segment) && !JAVA_KEYWORDS.has(segment));
}

/** Package path under `src/main/java/`, e.g. `com.myapp` -> `com/myapp`. */
export function javaPackagePath(basePackage: string): string {
  return basePackage.replaceAll(".", "/");
}

export function parseJavaSettings(parsed: Record<string, unknown>): JavaSettings | string {
  if (!hasCommonSettings(parsed)) return INCOMPLETE_SETTINGS;
  if (typeof parsed.package !== "string" || !isValidJavaPackage(parsed.package)) {
    return "numenor.json is missing a valid `package`";
  }
  if (parsed.buildTool !== "maven") {
    return `numenor.json names buildTool ${JSON.stringify(parsed.buildTool)}, which this version of Númenor does not support (only "maven")`;
  }
  if (
    !Array.isArray(parsed.legacyModules) ||
    !parsed.legacyModules.every((item) => typeof item === "string")
  ) {
    return "numenor.json `legacyModules` must be a list of strings";
  }
  return parsed as unknown as JavaSettings;
}
