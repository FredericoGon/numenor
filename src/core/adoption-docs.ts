import { join } from "node:path";
import type { Ports } from "./ports.ts";
import type { BaselineCounts } from "./ratchet.ts";

/** A file `init` writes after the baselines are recorded. */
export interface WrittenFile {
  readonly path: string;
  readonly text: string;
}

function endWithNewline(text: string): string {
  return text.endsWith("\n") ? text : `${text}\n`;
}

/** The guidance section goes in `CLAUDE.md`, else in `AGENTS.md` when that exists, else a new `CLAUDE.md`. */
function guidanceFile(ports: Ports, root: string): WrittenFile {
  const section = endWithNewline(ports.pythonKit().guidanceSection);
  const path = ["CLAUDE.md", "AGENTS.md"].find((file) => ports.fs.exists(join(root, file)));
  if (path === undefined) return { path: "CLAUDE.md", text: section };
  const existing = ports.fs.readText(join(root, path));
  if (existing.trim() === "") return { path, text: section };
  return { path, text: `${endWithNewline(existing)}\n${section}` };
}

function standardsFile(ports: Ports, root: string): WrittenFile {
  const path = "docs/coding-standards.md";
  const block = endWithNewline(ports.pythonKit().standardsLinkBlock);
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
  root: string,
  packageName: string,
  legacyModules: number,
  counts: BaselineCounts,
): WrittenFile[] {
  const adr = {
    path: `docs/adr/${nextAdrNumber(ports, root)}-adopt-numenor.md`,
    text: adoptionAdr(packageName, legacyModules, counts),
  };
  const gitignore = gitignoreFile(ports, root);
  return [
    guidanceFile(ports, root),
    standardsFile(ports, root),
    adr,
    ...(gitignore === undefined ? [] : [gitignore]),
  ];
}
