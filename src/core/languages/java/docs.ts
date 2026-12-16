import { adoptionFiles, type WrittenFile } from "../../adoption-docs.ts";
import type { Ports } from "../../ports.ts";
import type { ProjectLocation } from "../../project-folder.ts";
import type { JavaBaselineCounts } from "./baselines.ts";
import { javaKit } from "./kit.ts";

function javaAdoptionAdr(
  basePackage: string,
  legacyModules: number,
  counts: JavaBaselineCounts,
): string {
  return [
    "# Adopt Númenor, with the hexagonal pattern as the target layout",
    "",
    "This project adopts the Númenor coding-standards kit for Java. The kit's pages and tool presets",
    "are committed under `.numenor/`, with the kit's Maven profile between the `numenor:start` and",
    "`numenor:end` markers in `pom.xml`. `npm run check` runs Spotless, Error Prone with NullAway,",
    "Checkstyle, ArchUnit and the project's tests.",
    "",
    `The target layout is the hexagonal pattern under \`${basePackage}\`: \`${basePackage}.core\`,`,
    `\`${basePackage}.adapters\` and \`${basePackage}.entrypoints\`, with dependencies pointing inwards.`,
    "Adoption moved no existing code. Files outside the layers are legacy modules, listed in",
    "`numenor.json`.",
    "",
    "Existing violations are held by a ratchet: they are recorded as baselines that can only shrink.",
    "The check fails on a stale entry, on a new module outside the layers, and on any loosening",
    "compared with the base branch.",
    "",
    "## Starting baseline",
    "",
    `- Lint: ${String(counts.lint)} violations${counts.lint > 0 ? " in `.numenor-baseline/lint.json`" : ""}`,
    `- Format: ${String(counts.format)} unformatted files${counts.format > 0 ? " in `.numenor-baseline/format.json`" : ""}`,
    `- Architecture: ${String(legacyModules)} legacy modules`,
    "",
  ].join("\n");
}

/** The guidance, the standards page and the adoption ADR of a Java project. */
export function javaAdoptionDocs(
  ports: Ports,
  location: ProjectLocation,
  basePackage: string,
  legacyModules: number,
  counts: JavaBaselineCounts,
): WrittenFile[] {
  return adoptionFiles(
    ports,
    location,
    javaKit(ports),
    javaAdoptionAdr(basePackage, legacyModules, counts),
  );
}
