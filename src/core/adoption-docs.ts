import { join } from "node:path";
import { type ProjectLocation, pathFromRoot } from "./project-folder.ts";
import type { Ports } from "./ports.ts";
import type { BaselineCounts } from "./ratchet.ts";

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

function gitignoreFile(ports: Ports, root: string): WrittenFile | undefined {
  const path = ".gitignore";
  const existing = ports.fs.exists(join(root, path)) ? ports.fs.readText(join(root, path)) : "";
  const covered = existing.split(/\r?\n/).some((line) => /^\/?\.coverage$/.test(line.trim()));
  if (covered) return undefined;
  const separator = existing === "" || existing.endsWith("\n") ? "" : "\n";
  return { path, text: `${existing}${separator}.coverage\n` };
}

function nextAdrNumber(ports: Ports, root: string): string {
  let max = 0;
  for (const entry of ports.fs.readDirectory(join(root, "docs/adr"))) {
    const match = /^(\d+)-/.exec(entry);
    if (match !== null) max = Math.max(max, Number(match[1]));
  }
  return String(max + 1).padStart(4, "0");
}

function adoptionAdr(packageName: string, legacyModules: number, counts: BaselineCounts): string {
  return [
    "# Adopt Númenor, with the hexagonal pattern as the target layout",
    "",
    "This project adopts the Númenor coding-standards kit for Python. The kit's pages and tool presets",
    "are committed under `.numenor/`, and `npm run check` runs the format check, Ruff, basedpyright,",
    "import-linter and pytest.",
    "",
    `The target layout is the hexagonal pattern: \`${packageName}.core\`, \`${packageName}.adapters\` and`,
    `\`${packageName}.entrypoints\`, with imports pointing inwards. Adoption moved no existing code. Modules`,
    "outside the layers are legacy modules, listed in `numenor.json`.",
    "",
    "Existing violations are held by a ratchet: they are recorded as baselines that can only shrink.",
    "The check fails on a stale entry, on a new module outside the layers, and on any loosening",
    "compared with the base branch.",
    "",
    "## Starting baseline",
    "",
    `- Lint: ${String(counts.lint)} (file, rule) entries`,
    `- Format: ${String(counts.format)} files not yet formatted`,
    `- Types: ${String(counts.types)} basedpyright baseline entries`,
    `- Architecture: ${String(legacyModules)} legacy modules`,
    "",
  ].join("\n");
}

export function adoptionDocs(
  ports: Ports,
  location: ProjectLocation,
  packageName: string,
  legacyModules: number,
  counts: BaselineCounts,
): WrittenFile[] {
  const root = location.folder;
  const kit = ports.pythonKit();
  const adr = {
    path: `docs/adr/${nextAdrNumber(ports, root)}-adopt-numenor.md`,
    text: adoptionAdr(packageName, legacyModules, counts),
  };
  const gitignore = gitignoreFile(ports, root);
  return [
    guidanceFile(ports, location, kit.guidanceSection),
    standardsFile(ports, root, kit.standardsLinkBlock),
    adr,
    ...(gitignore === undefined ? [] : [gitignore]),
  ];
}

function typescriptAdoptionAdr(legacyModules: number): string {
  return [
    "# Adopt Númenor, with the hexagonal pattern as the target layout",
    "",
    "This project adopts the Númenor coding-standards kit for TypeScript. The kit's pages and tool",
    "presets are committed under `.numenor/`: ESLint with typescript-eslint, Prettier, `tsc --noEmit`",
    "and dependency-cruiser, next to the project's own `npm test`. `npm run check` runs them.",
    "",
    "The target layout is the hexagonal pattern: `src/core`, `src/adapters` and `src/entrypoints`,",
    "with imports pointing inwards. Adoption moved no existing code. Files outside the layers are",
    "legacy modules, listed in `numenor.json`.",
    "",
    "Existing violations are held by a ratchet: they are recorded as baselines that can only shrink.",
    "The check fails on a stale entry, on a new module outside the layers, and on any loosening",
    "compared with the base branch.",
    "",
    "## Starting baseline",
    "",
    `- Architecture: ${String(legacyModules)} legacy modules`,
    "",
  ].join("\n");
}

/** The guidance, the standards page and the adoption ADR of a TypeScript project. */
export function typescriptAdoptionDocs(
  ports: Ports,
  location: ProjectLocation,
  legacyModules: number,
): WrittenFile[] {
  const root = location.folder;
  const kit = ports.typescriptKit();
  return [
    guidanceFile(ports, location, kit.guidanceSection),
    standardsFile(ports, root, kit.standardsLinkBlock),
    {
      path: `docs/adr/${nextAdrNumber(ports, root)}-adopt-numenor.md`,
      text: typescriptAdoptionAdr(legacyModules),
    },
  ];
}
