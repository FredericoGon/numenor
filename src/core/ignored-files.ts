import { relative, resolve } from "node:path";
import type { Ports } from "./ports.ts";

/** The ports with every file written through them remembered, as absolute paths. */
export function trackWrites(ports: Ports): { readonly ports: Ports; readonly written: string[] } {
  const written: string[] = [];
  return {
    written,
    ports: {
      ...ports,
      fs: {
        ...ports.fs,
        writeText(path, text) {
          written.push(path);
          ports.fs.writeText(path, text);
        },
      },
    },
  };
}

/**
 * Warnings about the files a command wrote: each one git ignores (it is not in the commit unless
 * added with `git add -f`), and the ones outside the project folder.
 */
export function writeWarnings(ports: Ports, folder: string, written: readonly string[]): string[] {
  const paths = [...new Set(written.map((path) => relative(folder, resolve(folder, path))))]
    .map((path) => path.split("\\").join("/"))
    .sort();
  if (paths.length === 0) return [];
  const lines = ports.git
    .ignoredFiles(folder, paths)
    .map(
      (path) =>
        `Warning: ${path} is ignored by git, so it is not in the adoption commit unless you add it with \`git add -f\` or change the ignore rule.`,
    );
  const outside = paths.filter((path) => path.startsWith("../"));
  if (outside.length > 0) {
    lines.push(`Files written outside the project folder: ${outside.join(", ")}`);
  }
  return lines;
}

/** Puts the warnings, if any, in front of the closing "Next:" line of a summary. */
export function withWarnings(stdout: string, warnings: readonly string[]): string {
  if (warnings.length === 0) return stdout;
  const at = stdout.lastIndexOf("\nNext:");
  const block = `\n${warnings.join("\n")}\n`;
  return at < 0 ? `${stdout}${block}` : `${stdout.slice(0, at)}${block}${stdout.slice(at)}`;
}
