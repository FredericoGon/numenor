import { join } from "node:path";
import { adoptionFiles, type WrittenFile } from "../../adoption-docs.ts";
import type { Ports } from "../../ports.ts";
import type { ProjectLocation } from "../../project-folder.ts";
import { pythonKit } from "./kit.ts";
import type { BaselineCounts } from "./ratchet.ts";

function gitignoreFile(ports: Ports, root: string): WrittenFile | undefined {
  const path = ".gitignore";
  const existing = ports.fs.exists(join(root, path)) ? ports.fs.readText(join(root, path)) : "";
  const covered = existing.split(/\r?\n/).some((line) => /^\/?\.coverage$/.test(line.trim()));
  if (covered) return undefined;
  const separator = existing === "" || existing.endsWith("\n") ? "" : "\n";
  return { path, text: `${existing}${separator}.coverage\n` };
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

/** The guidance, the standards page, the adoption ADR and the `.gitignore` of a Python project. */
export function pythonAdoptionDocs(
  ports: Ports,
  location: ProjectLocation,
  packageName: string,
  legacyModules: number,
  counts: BaselineCounts,
): WrittenFile[] {
  const gitignore = gitignoreFile(ports, location.folder);
  return adoptionFiles(
    ports,
    location,
    pythonKit(ports),
    adoptionAdr(packageName, legacyModules, counts),
    gitignore === undefined ? [] : [gitignore],
  );
}
