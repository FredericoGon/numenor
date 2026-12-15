import { Refusal } from "../../init-support.ts";
import type { JavaKit } from "./kit.ts";

export const NUMENOR_START = "<!-- numenor:start -->";
export const NUMENOR_END = "<!-- numenor:end -->";

const TEMPLATE_INDENT = 4;

const TOP_LEVEL_CHILD =
  /^([ \t]+)<(?:modelVersion|parent|groupId|artifactId|version|packaging|name|description|properties|dependencies|dependencyManagement|build|profiles|repositories|modules)\b/m;

/**
 * Replaces every XML comment (`<!-- ... -->`) and CDATA section with spaces of the same length,
 * keeping line breaks so character offsets match `xml` 1:1.
 */
export function maskXmlComments(xml: string): string {
  let out = "";
  let i = 0;
  while (i < xml.length) {
    if (xml.startsWith("<!--", i)) {
      const end = xml.indexOf("-->", i + 4);
      if (end < 0) throw new Refusal("pom.xml contains an unclosed XML comment");
      out += maskRange(xml.slice(i, end + 3));
      i = end + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", i)) {
      const end = xml.indexOf("]]>", i + 9);
      if (end < 0) throw new Refusal("pom.xml contains an unclosed CDATA section");
      out += maskRange(xml.slice(i, end + 3));
      i = end + 3;
      continue;
    }
    out += xml[i] ?? "";
    i++;
  }
  return out;
}

function maskRange(slice: string): string {
  return slice.replaceAll(/[^\r\n]/g, " ");
}

const TAG = /<(\/?)[A-Za-z_][^\s/>]*((?:"[^"]*"|'[^']*'|[^"'>])*)>/g;

/**
 * Keeps only the tags of `<project>` and its direct children, replacing everything else with spaces
 * so offsets match. A plugin's configuration can hold a `<profiles>` of its own, as
 * `spring-boot-maven-plugin`'s does. Expects comments to be masked already.
 */
function maskNestedElements(masked: string): string {
  let out = "";
  let kept = 0;
  let depth = 0;
  for (const match of masked.matchAll(TAG)) {
    const closing = match[1] === "/";
    const selfClosing = (match[2] ?? "").endsWith("/");
    if (closing) depth--;
    if (depth <= 1) {
      out += maskRange(masked.slice(kept, match.index)) + match[0];
      kept = match.index + match[0].length;
    }
    if (!closing && !selfClosing) depth++;
  }
  return out + maskRange(masked.slice(kept));
}

function escapeXmlText(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

const MODULES_OPEN = /<modules(?:\s[^>]*)?(?<!\/)>/;

/** Whether `pom.xml` declares `<modules>` outside comments (a multi-module reactor). */
export function hasModulesElement(xml: string): boolean {
  const masked = maskXmlComments(xml);
  return MODULES_OPEN.test(masked);
}

/**
 * Where `pom.xml` says its parent pom is, relative to its own folder: Maven's default `../pom.xml`
 * when it names a parent without a `<relativePath>`. Undefined without a parent, or when an empty
 * `<relativePath/>` sends Maven to the repositories.
 */
export function parentRelativePath(xml: string): string | undefined {
  const masked = maskXmlComments(xml);
  const open = /<parent(?:\s[^>]*)?(?<!\/)>/.exec(maskNestedElements(masked));
  if (open === null) return undefined;
  const parent = masked.slice(open.index, masked.indexOf("</parent>", open.index));
  if (/<relativePath\s*\/>/.test(parent)) return undefined;
  const path = /<relativePath(?:\s[^>]*)?>([^<]*)</.exec(parent)?.[1];
  if (path === undefined) return "../pom.xml";
  return path.trim() === "" ? undefined : path.trim();
}

/**
 * Detects Lombok or MapStruct's processor declared in `<dependencies>` when `pom.xml` has no
 * `<annotationProcessorPaths>` configuration (ADR 0012).
 */
export function findClasspathOnlyProcessor(xml: string): string | undefined {
  const masked = maskXmlComments(xml);
  const hasProcessorPaths =
    /<annotationProcessorPaths(?:\s[^>]*)?>[\s\S]*?<\/annotationProcessorPaths>/.test(masked);
  if (hasProcessorPaths) return undefined;

  const projectDepsOnly = masked
    .replaceAll(/<dependencyManagement(?:\s[^>]*)?>[\s\S]*?<\/dependencyManagement>/g, "")
    .replaceAll(/<plugins(?:\s[^>]*)?>[\s\S]*?<\/plugins>/g, "");

  for (const match of projectDepsOnly.matchAll(
    /<dependency(?:\s[^>]*)?>([\s\S]*?)<\/dependency>/g,
  )) {
    const body = match[1] ?? "";
    const groupId = /<groupId>\s*([^<\s]+)\s*<\/groupId>/.exec(body)?.[1];
    const artifactId = /<artifactId>\s*([^<\s]+)\s*<\/artifactId>/.exec(body)?.[1];
    if (artifactId === "lombok" && (groupId === undefined || groupId === "org.projectlombok")) {
      return "Lombok (org.projectlombok:lombok)";
    }
    if (
      artifactId === "mapstruct-processor" &&
      (groupId === undefined || groupId === "org.mapstruct")
    ) {
      return "MapStruct processor (org.mapstruct:mapstruct-processor)";
    }
  }
  return undefined;
}

/** Detects one indentation unit (`\t` or spaces) from direct children of `<project>`. */
export function detectPomIndent(xml: string): string {
  const masked = maskXmlComments(xml);
  const projectOpen = /<project(?:\s[^>]*)?>/.exec(masked);
  const body =
    projectOpen === null ? masked : masked.slice(projectOpen.index + projectOpen[0].length);
  const child = TOP_LEVEL_CHILD.exec(body)?.[1];
  if (child !== undefined) return child.startsWith("\t") ? "\t" : child;
  const fallback = /^([ \t]+)<[A-Za-z]/m.exec(body)?.[1];
  if (fallback !== undefined) return fallback.startsWith("\t") ? "\t" : fallback;
  return "    ";
}

/** Renders `kit/java/pom-profile.xml` with versions from `versions.json` and Error Prone args. */
export function renderPomProfile(kit: JavaKit): string {
  const args = kit.errorProneArgs
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");

  let rendered = kit.pomProfileXml.replaceAll(
    /\{\{version:([^}]+)\}\}/g,
    (_full, coord: string) => {
      const version = kit.versions[coord];
      if (version === undefined) {
        throw new Error(`kit/java/versions.json has no version for "${coord}"`);
      }
      return version;
    },
  );

  rendered = rendered.replace(/^([ ]*)\{\{errorProneArgs\}\}$/m, (_full, lead: string) =>
    args.map((arg) => `${lead}<arg>${escapeXmlText(arg)}</arg>`).join("\n"),
  );

  if (rendered.includes("{{")) {
    throw new Error("kit/java/pom-profile.xml contains an unresolved placeholder");
  }
  return rendered.trimEnd();
}

function reindentBlock(block: string, indent: string, baseDepth: number, eol: string): string {
  return block
    .split(/\r?\n/)
    .map((line) => {
      if (line.trim() === "") return "";
      const spaces = /^ */.exec(line)?.[0].length ?? 0;
      const level = Math.floor(spaces / TEMPLATE_INDENT);
      return `${indent.repeat(baseDepth + level)}${line.slice(spaces)}`;
    })
    .join(eol);
}

function markedProfileLines(
  renderedProfile: string,
  indent: string,
  baseDepth: number,
  eol: string,
): string {
  const pad = indent.repeat(baseDepth);
  return [
    `${pad}${NUMENOR_START}`,
    reindentBlock(renderedProfile, indent, baseDepth, eol),
    `${pad}${NUMENOR_END}`,
  ].join(eol);
}

/**
 * Inserts the marked `numenor` profile into `pom.xml`, keeping its indentation and comments,
 * and skipping XML comments and nested elements when locating `<profiles>`, `</profiles>` and
 * `</project>`.
 */
export function insertMarkedProfile(pomXml: string, renderedProfile: string): string {
  if (pomXml.includes(NUMENOR_START) || pomXml.includes(NUMENOR_END)) {
    throw new Refusal("pom.xml already contains a Númenor marker region");
  }
  const masked = maskXmlComments(pomXml);
  if (MODULES_OPEN.test(masked)) {
    throw new Refusal(
      "pom.xml declares <modules>: v1 supports only single-module Maven projects (ADR 0012)",
    );
  }

  const eol = pomXml.includes("\r\n") ? "\r\n" : "\n";
  const indent = detectPomIndent(pomXml);

  const topLevel = maskNestedElements(masked);
  const selfClosingProfiles = [...topLevel.matchAll(/<profiles(?:\s[^>]*)?\/>/g)];
  const openProfiles = [...topLevel.matchAll(/<profiles(?:\s[^>]*)?(?<!\/)>/g)];
  const closeProfiles = [...topLevel.matchAll(/<\/profiles>/g)];

  if (selfClosingProfiles.length > 0) {
    if (selfClosingProfiles.length > 1 || openProfiles.length > 0 || closeProfiles.length > 0) {
      throw new Refusal(
        "pom.xml has multiple <profiles> elements; cannot place the numenor profile safely",
      );
    }
    const tag = selfClosingProfiles[0];
    if (tag?.index === undefined) throw new Refusal("cannot locate <profiles/> in pom.xml");
    const region = markedProfileLines(renderedProfile, indent, 2, eol);
    const replacement = `<profiles>${eol}${region}${eol}${indent}</profiles>`;
    return `${pomXml.slice(0, tag.index)}${replacement}${pomXml.slice(tag.index + tag[0].length)}`;
  }

  if (openProfiles.length > 0 || closeProfiles.length > 0) {
    if (openProfiles.length !== 1 || closeProfiles.length !== 1) {
      throw new Refusal(
        "pom.xml has unmatched or multiple <profiles> tags; cannot place the numenor profile safely",
      );
    }
    const open = openProfiles[0];
    const close = closeProfiles[0];
    if (open?.index === undefined || close?.index === undefined || open.index >= close.index) {
      throw new Refusal(
        "pom.xml has malformed <profiles> tags; cannot place the numenor profile safely",
      );
    }
    const inside = masked.slice(open.index, close.index);
    if (/<id>\s*numenor\s*<\/id>/.test(inside)) {
      throw new Refusal("pom.xml already defines a `numenor` profile");
    }
    const region = markedProfileLines(renderedProfile, indent, 2, eol);
    const lineStart = pomXml.lastIndexOf("\n", close.index) + 1;
    const beforeClose = pomXml.slice(lineStart, close.index);
    if (/^[ \t]*$/.test(beforeClose)) {
      return `${pomXml.slice(0, lineStart)}${region}${eol}${pomXml.slice(lineStart)}`;
    }
    return `${pomXml.slice(0, close.index)}${eol}${region}${eol}${indent}${pomXml.slice(close.index)}`;
  }

  const closeProjects = [...topLevel.matchAll(/<\/project>/g)];
  if (closeProjects.length !== 1) {
    throw new Refusal(
      "pom.xml must contain a single closing </project> tag so the numenor profile can be placed",
    );
  }
  const closeProject = closeProjects[0];
  if (closeProject?.index === undefined) {
    throw new Refusal("cannot locate </project> in pom.xml");
  }
  const region = markedProfileLines(renderedProfile, indent, 2, eol);
  const block = `${indent}<profiles>${eol}${region}${eol}${indent}</profiles>${eol}`;
  const lineStart = pomXml.lastIndexOf("\n", closeProject.index) + 1;
  const beforeClose = pomXml.slice(lineStart, closeProject.index);
  if (/^[ \t]*$/.test(beforeClose)) {
    return `${pomXml.slice(0, lineStart)}${block}${pomXml.slice(lineStart)}`;
  }
  return `${pomXml.slice(0, closeProject.index)}${eol}${block}${pomXml.slice(closeProject.index)}`;
}

/** Extracts the text between (and including) the Númenor markers in `pom.xml`, or undefined. */
export function extractMarkedRegion(pomXml: string): string | undefined {
  const start = pomXml.indexOf(NUMENOR_START);
  const end = pomXml.indexOf(NUMENOR_END);
  if (start < 0 || end < 0 || end <= start) return undefined;
  if (pomXml.includes(NUMENOR_START, start + 1)) return undefined;
  if (pomXml.includes(NUMENOR_END, end + 1)) return undefined;
  return pomXml.slice(start, end + NUMENOR_END.length);
}

/** The marked region text expected inside `pomXml` for `renderedProfile`, using its indent and EOL. */
export function expectedMarkedRegion(pomXml: string, renderedProfile: string): string {
  const eol = pomXml.includes("\r\n") ? "\r\n" : "\n";
  const indent = detectPomIndent(pomXml);
  const pad = indent.repeat(2);
  return [
    NUMENOR_START,
    reindentBlock(renderedProfile, indent, 2, eol),
    `${pad}${NUMENOR_END}`,
  ].join(eol);
}

/** Whether `pomXml`'s marked `numenor` profile matches what the kit generates. */
export function pomProfileMatches(pomXml: string, renderedProfile: string): boolean {
  try {
    const actual = extractMarkedRegion(pomXml);
    if (actual === undefined) return false;
    return actual === expectedMarkedRegion(pomXml, renderedProfile);
  } catch {
    return false;
  }
}

/**
 * Replaces the marked `numenor` profile region in `pomXml` with `renderedProfile`, keeping the
 * file's indentation, line endings, comments and everything outside the markers intact.
 */
export function replaceMarkedProfile(pomXml: string, renderedProfile: string): string {
  const start = pomXml.indexOf(NUMENOR_START);
  const end = pomXml.indexOf(NUMENOR_END);
  if (
    start < 0 ||
    end < 0 ||
    end <= start ||
    pomXml.includes(NUMENOR_START, start + 1) ||
    pomXml.includes(NUMENOR_END, end + 1)
  ) {
    throw new Refusal(
      `pom.xml does not contain a valid marked region (${NUMENOR_START} ... ${NUMENOR_END})`,
    );
  }
  const replacement = expectedMarkedRegion(pomXml, renderedProfile);
  return `${pomXml.slice(0, start)}${replacement}${pomXml.slice(end + NUMENOR_END.length)}`;
}
