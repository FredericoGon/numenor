import { posix } from "node:path";
import { Refusal } from "../../init-support.ts";
import type { LooseningFindings, ReadFile } from "../language.ts";
import { parentRelativePath } from "./pom-text.ts";

/** Every value each property has in the project's pom and its parents, profiles included. */
type Properties = ReadonlyMap<string, readonly string[]>;

export function looseningError(
  message: string,
  summary = message,
): Extract<LooseningFindings, { status: "error" }> {
  return { status: "error", message: `${message}.`, summary };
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
 * `pom.xml` and its parent poms that `read` finds, by path relative to the project folder, with
 * comments removed. Maven merges the compiler settings of all of them.
 */
function readPoms(read: ReadFile): Map<string, string> {
  const poms = new Map<string, string>();
  let path = "pom.xml";
  let xml = read(path);
  while (xml !== undefined && !poms.has(path)) {
    poms.set(path, stripXmlCommentsForValues(xml));
    const relative = parentRelativePath(xml);
    if (relative === undefined) break;
    const named = posix.join(posix.dirname(path), relative.replaceAll("\\", "/"));
    // `<relativePath>` may name the parent's folder.
    const inFolder = posix.join(named, "pom.xml");
    xml = read(inFolder);
    path = xml === undefined ? named : inFolder;
    xml ??= read(named);
  }
  return poms;
}

function readProperties(poms: Iterable<string>): Properties {
  const properties = new Map<string, string[]>();
  for (const pom of poms) {
    for (const block of pom.matchAll(/<properties(?:\s[^>]*)?>([\s\S]*?)<\/properties\s*>/g)) {
      for (const match of (block[1] ?? "").matchAll(
        /<([A-Za-z_][\w.-]*)(?:\s[^>]*)?(?<!\/)>([^<]*)<\/\1\s*>/g,
      )) {
        const name = match[1] ?? "";
        properties.set(name, [...(properties.get(name) ?? []), (match[2] ?? "").trim()]);
      }
    }
  }
  return properties;
}

/** Replaces each `${name}` with all the values the poms give it; an unknown one stays. */
function resolve(text: string, properties: Properties, seen: readonly string[] = []): string {
  return text.replaceAll(/\$\{([^}]+)\}/g, (full, name: string) => {
    const values = properties.get(name);
    if (values === undefined || seen.includes(name)) return full;
    return values.map((value) => resolve(value, properties, [...seen, name])).join(" ");
  });
}

/**
 * Counts the `-nowarn` arguments in a pom without comments: `<compilerArgument>`, child elements of `<compilerArgs>`, and `<nowarn>` inside
 * `<compilerArguments>`.
 */
function countNowarnCompilerArgs(stripped: string, properties: Properties): number {
  let count = 0;
  for (const match of stripped.matchAll(
    /<compilerArgument(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/compilerArgument\s*>/g,
  )) {
    count += countNowarnTokens(resolve(match[1] ?? "", properties));
  }
  for (const match of stripped.matchAll(
    /<compilerArgs(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/compilerArgs\s*>/g,
  )) {
    const body = match[1] ?? "";
    for (const arg of body.matchAll(/<([A-Za-z_][\w:.-]*)(?:\s[^>]*)?(?<!\/)>([^<]*)<\/\1\s*>/g)) {
      count += countNowarnTokens(resolve(arg[2] ?? "", properties));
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

/** The `<execution>` elements of `maven-compiler-plugin` in a pom without comments. */
function compilerExecutions(stripped: string): string[] {
  return [...stripped.matchAll(/<plugin(?:\s[^>]*)?>[\s\S]*?<\/plugin\s*>/g)]
    .map((match) => match[0])
    .filter((plugin) => /<artifactId>\s*maven-compiler-plugin\s*<\/artifactId\s*>/.test(plugin))
    .flatMap((plugin) => [...plugin.matchAll(/<execution(?:\s[^>]*)?>[\s\S]*?<\/execution\s*>/g)])
    .map((match) => match[0]);
}

/**
 * How often a pom hides compiler warnings, per way of doing it. The kit's profile wins over the
 * plugin's own `<configuration>` but not over an `<execution>`'s, so only there do
 * `<showWarnings>` and `combine.self` matter.
 */
function countHiddenWarnings(stripped: string, properties: Properties): Map<string, number> {
  let showWarnings = 0;
  let overrides = 0;
  for (const execution of compilerExecutions(stripped)) {
    for (const match of execution.matchAll(
      /<showWarnings(?:\s[^>]*)?(?<!\/)>([^<]*)<\/showWarnings\s*>/g,
    )) {
      const values = resolve(match[1] ?? "", properties)
        .trim()
        .split(/\s+/);
      if (values.some((value) => value.toLowerCase() !== "true")) showWarnings++;
    }
    overrides += [
      ...execution.matchAll(
        /<(?:configuration|compilerArgs)\s[^>]*?\bcombine\.self\s*=\s*["'](?:override|remove)["']/g,
      ),
    ].length;
  }
  return new Map([
    ["-nowarn compiler argument", countNowarnCompilerArgs(stripped, properties)],
    ["<showWarnings> that hides warnings in a compiler execution", showWarnings],
    ["combine.self that drops the kit's flags in a compiler execution", overrides],
  ]);
}

function hiddenWarningsByPom(read: ReadFile): Map<string, Map<string, number>> | string {
  try {
    const poms = readPoms(read);
    const properties = readProperties(poms.values());
    return new Map([...poms].map(([path, xml]) => [path, countHiddenWarnings(xml, properties)]));
  } catch (error) {
    if (error instanceof Refusal) return error.message;
    throw error;
  }
}

/**
 * Settings added to `pom.xml`, or to a parent pom in the repository, that hide Error Prone and
 * NullAway warnings from the compile step, which then passes.
 */
export function compilerLoosenings(base: ReadFile, current: ReadFile): LooseningFindings {
  const before = hiddenWarningsByPom(base);
  if (typeof before === "string") return looseningError(`On base branch: ${before}`, before);
  const after = hiddenWarningsByPom(current);
  if (typeof after === "string") return looseningError(after);

  const loosenings: string[] = [];
  for (const [path, counts] of after) {
    for (const [what, count] of counts) {
      for (let index = (before.get(path)?.get(what) ?? 0) + 1; index <= count; index++) {
        const suffix = index === 1 ? "" : ` (#${String(index)})`;
        loosenings.push(`${path}: added ${what}${suffix}`);
      }
    }
  }
  return { status: "found", loosenings };
}
