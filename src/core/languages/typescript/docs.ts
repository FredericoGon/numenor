import { adoptionFiles, type WrittenFile } from "../../adoption-docs.ts";
import type { Ports } from "../../ports.ts";
import type { ProjectLocation } from "../../project-folder.ts";
import { typescriptKit } from "./kit.ts";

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
  return adoptionFiles(ports, location, typescriptKit(ports), typescriptAdoptionAdr(legacyModules));
}
