import { join } from "node:path";
import type { Ports } from "./ports.ts";

const SUPPRESSION =
  /#\s*(?:(?:ruff:\s*)?noqa|ruff:\s*ignore|type:\s*ignore|pyright:\s*ignore)\b(?:\[[^\]]*\]|:\s*[A-Za-z]+\d+(?:[\s,]+[A-Za-z]+\d+)*)?/gi;

/** Suppression comments in Python source, as normalized text, in order of appearance. */
export function findSuppressions(source: string): string[] {
  return [...source.matchAll(SUPPRESSION)].map((match) => match[0].replaceAll(/\s+/g, " "));
}

function counts(items: readonly string[]): Map<string, number> {
  const result = new Map<string, number>();
  for (const item of items) result.set(item, (result.get(item) ?? 0) + 1);
  return result;
}

function isPythonSource(file: string): boolean {
  return file.endsWith(".py") || file.endsWith(".pyi");
}

function currentSource(ports: Ports, root: string, file: string): string {
  const abs = join(root, file);
  return ports.fs.exists(abs) && !ports.fs.isDirectory(abs) ? ports.fs.readText(abs) : "";
}

/**
 * Suppression comments added on the branch: per Python file, each comment text that occurs more
 * often than at the merge-base. Line numbers are ignored, so a moved comment is not added and a
 * removed one is not reported.
 */
export function addedSuppressions(ports: Ports, root: string, mergeBase: string): string[] {
  const added: string[] = [];
  for (const file of ports.git.changedFiles(root, mergeBase).filter(isPythonSource)) {
    const before = counts(findSuppressions(ports.git.showFile(root, mergeBase, file) ?? ""));
    const after = counts(findSuppressions(currentSource(ports, root, file)));
    for (const [text, count] of after) {
      for (let index = (before.get(text) ?? 0) + 1; index <= count; index++) {
        const suffix = index === 1 ? "" : ` (#${String(index)})`;
        added.push(`suppression: added ${file} ${JSON.stringify(text)}${suffix}`);
      }
    }
  }
  return added;
}
