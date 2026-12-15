import { dirname, join } from "node:path";
import { Refusal } from "../../init-support.ts";
import type { Ports } from "../../ports.ts";
import { addedSuppressions, type SuppressionRules } from "../../suppressions.ts";
import { isRecord } from "../../toml-parse.ts";
import type { LooseningFindings, ReadFile } from "../language.ts";
import { JAVA_FORMAT_BASELINE, JAVA_LINT_BASELINE } from "./baselines.ts";
import { hasNullMarkedAnnotation } from "./check.ts";
import { JAVA_LAYERS } from "./placement.ts";
import { extractMarkedRegion } from "./pom-text.ts";
import { javaPackagePath, parseJavaSettings, type JavaSettings } from "./settings.ts";

function normalizeWhitespace(text: string): string {
  return text.replaceAll(/\s+/g, " ").trim();
}

function parseSettingsSnapshot(raw: string | undefined): JavaSettings | string {
  if (raw === undefined) return "numenor.json not found";
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return "numenor.json is not valid JSON";
  }
  if (!isRecord(parsed)) return "numenor.json is not a JSON object";
  if (parsed.language !== "java") {
    return `numenor.json names language ${JSON.stringify(parsed.language)}, expected "java"`;
  }
  return parseJavaSettings(parsed);
}

function parseFormatBaseline(raw: string | undefined): Set<string> | string {
  if (raw === undefined) return new Set();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return `${JAVA_FORMAT_BASELINE} is not valid JSON`;
  }
  if (
    !isRecord(parsed) ||
    !Array.isArray(parsed.files) ||
    !parsed.files.every((item) => typeof item === "string")
  ) {
    return `${JAVA_FORMAT_BASELINE} must contain a \`files\` list of strings`;
  }
  return new Set(parsed.files.map((file) => file.replaceAll("\\", "/")));
}

function parseLintBaseline(raw: string | undefined): Map<string, number> | string {
  if (raw === undefined) return new Map();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return `${JAVA_LINT_BASELINE} is not valid JSON`;
  }
  if (!isRecord(parsed) || !isRecord(parsed.files)) {
    return `${JAVA_LINT_BASELINE} must contain a \`files\` map of rule counts`;
  }
  const counts = new Map<string, number>();
  for (const [rawFile, rules] of Object.entries(parsed.files)) {
    if (!isRecord(rules)) {
      return `${JAVA_LINT_BASELINE}: entry for "${rawFile}" must be an object`;
    }
    const file = rawFile.replaceAll("\\", "/");
    for (const [rule, count] of Object.entries(rules)) {
      if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
        return `${JAVA_LINT_BASELINE}: count for "${file}" "${rule}" must be a non-negative integer`;
      }
      if (count > 0) counts.set(`${file}\0${rule}`, count);
    }
  }
  return counts;
}

function stripXmlCommentsForValues(xml: string): string {
  let out = "";
  let i = 0;
  while (i < xml.length) {
    if (xml.startsWith("<!--", i)) {
      const end = xml.indexOf("-->", i + 4);
      if (end < 0) throw new Refusal("pom.xml contains an unclosed XML comment");
      i = end + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", i)) {
      const end = xml.indexOf("]]>", i + 9);
      if (end < 0) throw new Refusal("pom.xml contains an unclosed CDATA section");
      out += xml.slice(i + 9, end).replaceAll("<", "&lt;");
      i = end + 3;
      continue;
    }
    out += xml[i] ?? "";
    i++;
  }
  return out;
}

function countNowarnTokens(text: string): number {
  let count = 0;
  for (const token of text.trim().split(/\s+/)) {
    if (token === "-nowarn") count++;
  }
  return count;
}

/**
 * Counts `-nowarn` arguments configured for `maven-compiler-plugin` in `pom.xml`, outside XML
 * comments: `<compilerArgument>`, child elements of `<compilerArgs>`, and `<nowarn>` inside
 * `<compilerArguments>`.
 */
function countNowarnCompilerArgs(pomXml: string | undefined): number | string {
  if (pomXml === undefined) return 0;
  let stripped: string;
  try {
    stripped = stripXmlCommentsForValues(pomXml);
  } catch (error) {
    if (error instanceof Refusal) return error.message;
    throw error;
  }

  let count = 0;
  for (const match of stripped.matchAll(
    /<compilerArgument(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/compilerArgument\s*>/g,
  )) {
    count += countNowarnTokens(match[1] ?? "");
  }
  for (const match of stripped.matchAll(
    /<compilerArgs(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/compilerArgs\s*>/g,
  )) {
    const body = match[1] ?? "";
    for (const arg of body.matchAll(/<([A-Za-z_][\w:.-]*)(?:\s[^>]*)?(?<!\/)>([^<]*)<\/\1\s*>/g)) {
      count += countNowarnTokens(arg[2] ?? "");
    }
  }
  for (const match of stripped.matchAll(
    /<compilerArguments(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/compilerArguments\s*>/g,
  )) {
    const body = match[1] ?? "";
    count += [...body.matchAll(/<nowarn(?:\s[^>]*)?(?:\/>|(?<!\/)>[\s\S]*?<\/nowarn\s*>)/g)].length;
  }
  return count;
}

function baselineGrowth(
  base: ReadFile,
  current: ReadFile,
  baseSettings: JavaSettings,
  currentSettings: JavaSettings,
): readonly string[] | string {
  const baseFormat = parseFormatBaseline(base(JAVA_FORMAT_BASELINE));
  if (typeof baseFormat === "string") return baseFormat;
  const currentFormat = parseFormatBaseline(current(JAVA_FORMAT_BASELINE));
  if (typeof currentFormat === "string") return currentFormat;

  const baseLint = parseLintBaseline(base(JAVA_LINT_BASELINE));
  if (typeof baseLint === "string") return baseLint;
  const currentLint = parseLintBaseline(current(JAVA_LINT_BASELINE));
  if (typeof currentLint === "string") return currentLint;

  const out: string[] = [];
  for (const file of currentFormat) {
    if (!baseFormat.has(file)) out.push(`format baseline: added ${file}`);
  }
  for (const [encoded, count] of currentLint) {
    const [file = "", rule = ""] = encoded.split("\0");
    for (let index = (baseLint.get(encoded) ?? 0) + 1; index <= count; index++) {
      const suffix = index === 1 ? "" : ` (#${String(index)})`;
      out.push(`lint baseline: added ${file} ${rule}${suffix}`);
    }
  }
  const baseLegacy = new Set(baseSettings.legacyModules);
  for (const mod of currentSettings.legacyModules) {
    if (!baseLegacy.has(mod)) out.push(`architecture baseline: added ${mod}`);
  }
  return out;
}

function removedNullMarkedFindings(
  base: ReadFile,
  current: ReadFile,
  changedFiles: readonly string[],
  basePackage: string,
  hasJavaFilesInDir: (relDir: string) => boolean,
): string[] {
  const baseDir = `src/main/java/${javaPackagePath(basePackage)}`;
  const layerRoots = new Set(JAVA_LAYERS.map((layer) => `${baseDir}/${layer}/package-info.java`));
  const layerPrefixes = JAVA_LAYERS.map((layer) => `${baseDir}/${layer}/`);
  const out: string[] = [];

  for (const file of changedFiles) {
    if (!file.endsWith("/package-info.java")) continue;
    if (!layerPrefixes.some((prefix) => file.startsWith(prefix))) continue;
    const before = base(file);
    if (before === undefined || !hasNullMarkedAnnotation(before)) continue;
    const after = current(file);
    if (after !== undefined) {
      if (!hasNullMarkedAnnotation(after)) out.push(`nullness: removed @NullMarked in ${file}`);
    } else if (layerRoots.has(file) || hasJavaFilesInDir(dirname(file))) {
      out.push(`nullness: removed @NullMarked in ${file}`);
    }
  }
  return out;
}

function looseningError(message: string, summary = message): LooseningFindings {
  return { status: "error", message: `${message}.`, summary };
}

/**
 * What got looser in a Java project between two revisions, apart from inline suppressions.
 * An upgrade-only branch may change `.numenor/`, the marked `pom.xml` region and baselines,
 * but still cannot add `-nowarn`, remove `@NullMarked`, or change the pattern or base package.
 */
export function javaLoosenings(
  base: ReadFile,
  current: ReadFile,
  changedFiles: readonly string[],
  upgradeOnly: boolean,
  hasJavaFilesInDir: (relDir: string) => boolean = () => true,
): LooseningFindings {
  const baseSettings = parseSettingsSnapshot(base("numenor.json"));
  if (typeof baseSettings === "string") {
    return looseningError(`On base branch: ${baseSettings}`, baseSettings);
  }
  const currentSettings = parseSettingsSnapshot(current("numenor.json"));
  if (typeof currentSettings === "string") {
    return looseningError(currentSettings);
  }

  const out: string[] = [];
  if ((currentSettings.pattern as string) !== (baseSettings.pattern as string)) {
    out.push(
      `numenor.json: changed pattern from ${JSON.stringify(baseSettings.pattern)} to ${JSON.stringify(currentSettings.pattern)}`,
    );
  }
  if (currentSettings.package !== baseSettings.package) {
    out.push(
      `numenor.json: changed package from ${JSON.stringify(baseSettings.package)} to ${JSON.stringify(currentSettings.package)}`,
    );
  }

  const basePom = base("pom.xml");
  const currentPom = current("pom.xml");

  if (!upgradeOnly) {
    for (const file of changedFiles) {
      if (file.startsWith(".numenor/")) out.push(`kit file: changed ${file}`);
    }
    const baseRegion = basePom === undefined ? undefined : extractMarkedRegion(basePom);
    const currentRegion = currentPom === undefined ? undefined : extractMarkedRegion(currentPom);
    if (baseRegion !== undefined && currentRegion !== baseRegion) {
      out.push(
        currentRegion === undefined
          ? "pom.xml: removed marked numenor profile"
          : "pom.xml: changed marked numenor profile",
      );
    }
    const growth = baselineGrowth(base, current, baseSettings, currentSettings);
    if (typeof growth === "string") return looseningError(growth);
    out.push(...growth);
  }

  const baseNowarn = countNowarnCompilerArgs(basePom);
  if (typeof baseNowarn === "string") {
    return looseningError(`On base branch: ${baseNowarn}`, baseNowarn);
  }
  const currentNowarn = countNowarnCompilerArgs(currentPom);
  if (typeof currentNowarn === "string") {
    return looseningError(currentNowarn);
  }
  for (let index = baseNowarn + 1; index <= currentNowarn; index++) {
    const suffix = index === 1 ? "" : ` (#${String(index)})`;
    out.push(`pom.xml: added -nowarn compiler argument${suffix}`);
  }

  out.push(
    ...removedNullMarkedFindings(
      base,
      current,
      changedFiles,
      baseSettings.package,
      hasJavaFilesInDir,
    ),
  );

  return { status: "found", loosenings: out };
}

// ---- Java source suppressions -------------------------------------------------------------------

const JAVA_ANNOTATION_SUPPRESSION =
  /@\s*(?:[A-Za-z_$][\w$]*\s*\.\s*)*(?:SuppressWarnings|SuppressFBWarnings|NullUnmarked)(?![A-Za-z0-9_$])/y;

const JAVA_LINE_COMMENT_SUPPRESSION = /^\/\/\s*(?:NOPMD\b|CHECKSTYLE:|spotless:off\b)/;
const JAVA_BLOCK_COMMENT_SUPPRESSION = /^\/\*+[\s*]*(?:NOPMD\b|CHECKSTYLE:|spotless:off\b)/;

function skipStringLiteral(source: string, start: number): number {
  if (source.startsWith('"""', start)) {
    let i = start + 3;
    while (i < source.length) {
      if (source[i] === "\\" && i + 1 < source.length) {
        i += 2;
        continue;
      }
      if (source.startsWith('"""', i)) return i + 3;
      i++;
    }
    return source.length;
  }
  const quote = source[start];
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i];
    i++;
    if (ch === "\\" && i < source.length) {
      i++;
      continue;
    }
    if (ch === quote || ch === "\n") return i;
  }
  return source.length;
}

function skipAnnotationParens(source: string, openParen: number): number {
  let depth = 0;
  let i = openParen;
  while (i < source.length) {
    if (source.startsWith("//", i)) {
      const nl = source.indexOf("\n", i + 2);
      i = nl < 0 ? source.length : nl + 1;
      continue;
    }
    if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      i = end < 0 ? source.length : end + 2;
      continue;
    }
    if (source[i] === '"' || source[i] === "'") {
      i = skipStringLiteral(source, i);
      continue;
    }
    if (source[i] === "(") {
      depth++;
      i++;
      continue;
    }
    if (source[i] === ")") {
      depth--;
      i++;
      if (depth === 0) return i;
      continue;
    }
    i++;
  }
  return source.length;
}

/**
 * Suppression annotations (`@SuppressWarnings`, `@SuppressFBWarnings`, `@NullUnmarked`) and
 * comment markers (`// NOPMD`, `// CHECKSTYLE:`, `// spotless:off`) in Java source, normalized.
 */
export function findJavaSuppressions(source: string): string[] {
  const found: string[] = [];
  let i = 0;
  while (i < source.length) {
    if (source.startsWith("//", i)) {
      const nl = source.indexOf("\n", i + 2);
      const end = nl < 0 ? source.length : nl;
      const comment = source.slice(i, end);
      if (JAVA_LINE_COMMENT_SUPPRESSION.test(comment)) {
        found.push(normalizeWhitespace(comment));
      }
      i = nl < 0 ? source.length : nl + 1;
      continue;
    }
    if (source.startsWith("/*", i)) {
      const close = source.indexOf("*/", i + 2);
      const end = close < 0 ? source.length : close + 2;
      const comment = source.slice(i, end);
      if (JAVA_BLOCK_COMMENT_SUPPRESSION.test(comment)) {
        found.push(normalizeWhitespace(comment));
      }
      i = end;
      continue;
    }
    if (source[i] === '"' || source[i] === "'") {
      i = skipStringLiteral(source, i);
      continue;
    }
    if (source[i] === "@") {
      JAVA_ANNOTATION_SUPPRESSION.lastIndex = i;
      const match = JAVA_ANNOTATION_SUPPRESSION.exec(source);
      if (match !== null) {
        let end = i + match[0].length;
        let next = end;
        while (next < source.length && /\s/.test(source[next] ?? "")) next++;
        if (source[next] === "(") end = skipAnnotationParens(source, next);
        found.push(normalizeWhitespace(source.slice(i, end)));
        i = end;
        continue;
      }
    }
    i++;
  }
  return found;
}

const JAVA_SUPPRESSIONS: SuppressionRules = {
  isSource: (file) => !file.startsWith(".numenor/") && file.endsWith(".java"),
  find: findJavaSuppressions,
};

/** What the branch loosened in a Java project compared with `mergeBase`. */
export function javaLooseningFindings(
  ports: Ports,
  root: string,
  _settings: JavaSettings,
  mergeBase: string,
  upgradeOnly: boolean,
): LooseningFindings {
  const readBase: ReadFile = (relPath) => ports.git.showFile(root, mergeBase, relPath);
  const readCurrent: ReadFile = (relPath) => {
    const abs = join(root, relPath);
    return ports.fs.exists(abs) && !ports.fs.isDirectory(abs) ? ports.fs.readText(abs) : undefined;
  };
  const hasJavaFilesInDir = (relDir: string): boolean => {
    const abs = join(root, relDir);
    if (!ports.fs.isDirectory(abs)) return false;
    return ports.fs
      .readDirectory(abs)
      .some((entry) => entry.endsWith(".java") && !ports.fs.isDirectory(join(abs, entry)));
  };

  const found = javaLoosenings(
    readBase,
    readCurrent,
    ports.git.changedFiles(root, mergeBase),
    upgradeOnly,
    hasJavaFilesInDir,
  );
  if (found.status === "error") return found;
  return {
    status: "found",
    loosenings: [
      ...found.loosenings,
      ...addedSuppressions(ports, root, mergeBase, JAVA_SUPPRESSIONS),
    ],
  };
}
