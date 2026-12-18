import { join } from "node:path";
import { type ProjectLocation, pathFromRoot } from "./project-folder.ts";
import type { Kit, Ports } from "./ports.ts";

/** A file `init` writes after the baselines are recorded. */
export interface WrittenFile {
  readonly path: string;
  readonly text: string;
  /** Set when the file replaced its existing Coding standards section. */
  readonly replacedSection?: boolean;
}

function endWithNewline(text: string): string {
  return text.endsWith("\n") ? text : `${text}\n`;
}

const STANDARDS_HEADING = /^##[ \t]+coding standards[ \t]*#*[ \t]*$/i;
const HEADING = /^(#{1,6})[ \t]/;

/** Replaces the first level-2 "Coding standards" section, up to the next heading of level 2 or higher. */
function replaceSection(existing: string, section: string): string | undefined {
  const lines = existing.split("\n");
  let fence: string | undefined;
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const marker = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker !== undefined) {
      if (fence === undefined) fence = marker.slice(0, 1);
      else if (fence === marker.slice(0, 1)) fence = undefined;
      continue;
    }
    if (fence !== undefined) continue;
    if (start < 0) {
      if (STANDARDS_HEADING.test(line.trimEnd())) start = i;
    } else if ((HEADING.exec(line)?.[1]?.length ?? 7) <= 2) {
      end = i;
      break;
    }
  }
  if (start < 0) return undefined;
  const before = lines.slice(0, start).join("\n");
  const after = lines.slice(end).join("\n");
  const head = before === "" ? "" : `${before}\n`;
  return after === "" ? `${head}${section}` : `${head}${section}\n${after}`;
}

/**
 * The guidance section goes in the repository root's `CLAUDE.md`, else in its `AGENTS.md` when
 * that exists, else a new `CLAUDE.md`. In a subfolder it links to the folder's standards page.
 * The path is relative to the project folder.
 */
function guidanceFile(
  ports: Ports,
  location: ProjectLocation,
  guidanceSection: string,
): WrittenFile {
  const prefix = pathFromRoot(location);
  const up =
    prefix === ""
      ? ""
      : `${prefix
          .split("/")
          .map(() => "..")
          .join("/")}/`;
  const standards = "docs/coding-standards.md";
  const section = endWithNewline(
    prefix === ""
      ? guidanceSection
      : guidanceSection
          .replaceAll(`\`${standards}\``, `\`${prefix}/${standards}\``)
          .replaceAll("Run `npm run check`", `Run \`npm run check\` in \`${prefix}/\``),
  );
  const exists = (file: string) => ports.fs.exists(join(location.repoRoot, file));
  const name = ["CLAUDE.md", "AGENTS.md"].find(exists);
  if (name === undefined) return { path: `${up}CLAUDE.md`, text: section };
  const path = `${up}${name}`;
  const existing = ports.fs.readText(join(location.repoRoot, name));
  if (existing.trim() === "") return { path, text: section };
  const replaced = replaceSection(existing, section);
  if (replaced !== undefined) return { path, text: replaced, replacedSection: true };
  return { path, text: `${endWithNewline(existing)}\n${section}` };
}

function standardsFile(ports: Ports, root: string, standardsLinkBlock: string): WrittenFile {
  const path = "docs/coding-standards.md";
  const block = endWithNewline(standardsLinkBlock);
  if (!ports.fs.exists(join(root, path))) {
    return { path, text: `# Coding standards\n\n${block}` };
  }
  return { path, text: `${block}\n${ports.fs.readText(join(root, path))}` };
}

function nextAdrNumber(ports: Ports, root: string): string {
  let max = 0;
  for (const entry of ports.fs.readDirectory(join(root, "docs/adr"))) {
    const match = /^(\d+)-/.exec(entry);
    if (match !== null) max = Math.max(max, Number(match[1]));
  }
  return String(max + 1).padStart(4, "0");
}

/** The guidance, the standards page and the adoption ADR, then the language's `extra` files. */
export function adoptionFiles(
  ports: Ports,
  location: ProjectLocation,
  kit: Kit,
  adrText: string,
  extra: readonly WrittenFile[] = [],
): WrittenFile[] {
  const root = location.folder;
  return [
    guidanceFile(ports, location, kit.guidanceSection),
    standardsFile(ports, root, kit.standardsLinkBlock),
    { path: `docs/adr/${nextAdrNumber(ports, root)}-adopt-numenor.md`, text: adrText },
    ...extra,
  ];
}

/** The paths, relative to `root`, that exist now: take it before `init` writes them. */
export function existingPaths(ports: Ports, root: string, paths: Iterable<string>): Set<string> {
  return new Set([...paths].filter((path) => ports.fs.exists(join(root, path))));
}

/** The summary's two lists: files `init` created, and files already in the repository it edited. */
export function writtenFileLists(
  files: readonly string[],
  existedBefore: ReadonlySet<string>,
): string[] {
  const created = files.filter((file) => !existedBefore.has(file));
  const edited = files.filter((file) => existedBefore.has(file));
  const lines: string[] = [];
  if (created.length > 0) lines.push("Created:", ...created.map((file) => `  ${file}`));
  if (edited.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push("Edited (already in the repository):", ...edited.map((file) => `  ${file}`));
  }
  return lines;
}
