import { join } from "node:path";
import type { Ports } from "./ports.ts";

/** What counts as a suppression comment in one language, and which files to look in. */
export interface SuppressionRules {
  isSource(file: string): boolean;
  /** The suppression comments in `source`, as normalized text, in order of appearance. */
  find(source: string): string[];
}

function counts(items: readonly string[]): Map<string, number> {
  const result = new Map<string, number>();
  for (const item of items) result.set(item, (result.get(item) ?? 0) + 1);
  return result;
}

function currentSource(ports: Ports, root: string, file: string): string {
  const abs = join(root, file);
  return ports.fs.exists(abs) && !ports.fs.isDirectory(abs) ? ports.fs.readText(abs) : "";
}

/**
 * Suppression comments added on the branch: per source file, each comment text that occurs more
 * often than at the merge-base. Line numbers are ignored, so a moved comment is not added and a
 * removed one is not reported.
 */
export function addedSuppressions(
  ports: Ports,
  root: string,
  mergeBase: string,
  rules: SuppressionRules,
): string[] {
  const added: string[] = [];
  for (const file of ports.git
    .changedFiles(root, mergeBase)
    .filter((file) => rules.isSource(file))) {
    const before = counts(rules.find(ports.git.showFile(root, mergeBase, file) ?? ""));
    const after = counts(rules.find(currentSource(ports, root, file)));
    for (const [text, count] of after) {
      for (let index = (before.get(text) ?? 0) + 1; index <= count; index++) {
        const suffix = index === 1 ? "" : ` (#${String(index)})`;
        added.push(`suppression: added ${file} ${JSON.stringify(text)}${suffix}`);
      }
    }
  }
  return added;
}
