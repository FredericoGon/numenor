export function readme(kitVersion: string, tools: string): string {
  return [
    "# Númenor",
    "",
    `This folder is managed by Númenor ${kitVersion}. Do not edit it: \`numenor check\` fails when it differs`,
    "from what the pinned kit version generates, and `numenor upgrade` rewrites it.",
    "",
    `Put project-specific settings in the project's own ${tools} configs, which extend`,
    "the presets here.",
    "",
  ].join("\n");
}

const README_VERSION = /^This folder is managed by Númenor (\S+)\. /m;

/** The kit version that wrote a `.numenor/README.md`, or undefined when it names none. */
export function kitVersionFromReadme(text: string): string | undefined {
  return README_VERSION.exec(text)?.[1];
}
