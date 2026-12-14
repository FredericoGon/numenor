import { isAbsolute, join, relative } from "node:path";
import { languageOf } from "./languages/language.ts";
import type { Ports } from "./ports.ts";
import type { LanguageSettings } from "./settings.ts";

interface FileDebt {
  readonly file: string;
  format: boolean;
  readonly lint: Map<string, number>;
  readonly types: Map<string, number>;
  architecture: boolean;
  total: number;
  /** Symlinks in the repository that point at this file; their entries repeat this file's. */
  readonly links: string[];
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The repository path a symlink points at, when `file` is a symlink to another file inside the
 * repository; otherwise undefined. The tools report such a file under both paths, so the baselines
 * hold its entries twice, and the report counts them once, under the target.
 */
function linkTarget(ports: Ports, root: string, file: string): string | undefined {
  const realRoot = ports.fs.realPath(root);
  const rel = relative(realRoot, ports.fs.realPath(join(root, file))).replaceAll("\\", "/");
  if (rel === "" || rel === file || rel.startsWith("..") || isAbsolute(rel)) return undefined;
  return rel;
}

function countedRules(rules: ReadonlyMap<string, number>): string {
  const sorted = [...rules].sort(([a], [b]) => compare(a, b));
  return sorted.map(([rule, n]) => (n > 1 ? `${rule} (${String(n)})` : rule)).join(", ");
}

/** Everything the baselines still record, grouped by file, biggest debts first, with totals. */
export function debtReport(ports: Ports, root: string, settings: LanguageSettings): string {
  const files = new Map<string, FileDebt>();
  const entry = (file: string): FileDebt => {
    let debt = files.get(file);
    if (debt === undefined) {
      debt = {
        file,
        format: false,
        lint: new Map(),
        types: new Map(),
        architecture: false,
        total: 0,
        links: [],
      };
      files.set(file, debt);
    }
    return debt;
  };
  const totals = { format: 0, lint: 0, types: 0, architecture: 0 };

  const addFormat = (file: string): void => {
    const debt = entry(file);
    debt.format = true;
    debt.total += 1;
    totals.format += 1;
  };
  const addLint = (file: string, rule: string, count: number): void => {
    const debt = entry(file);
    debt.lint.set(rule, (debt.lint.get(rule) ?? 0) + count);
    debt.total += count;
    totals.lint += count;
  };
  const addTypes = (file: string, code: string, count: number): void => {
    const debt = entry(file);
    debt.types.set(code, (debt.types.get(code) ?? 0) + count);
    debt.total += count;
    totals.types += count;
  };
  languageOf(ports.languages, settings).debt(ports, root, settings, {
    format: addFormat,
    lint: addLint,
    types: addTypes,
    architecture: (file) => {
      const debt = entry(file);
      debt.architecture = true;
      debt.total += 1;
      totals.architecture += 1;
    },
  });

  for (const debt of [...files.values()]) {
    const target = linkTarget(ports, root, debt.file);
    if (target === undefined) continue;
    files.delete(debt.file);
    entry(target).links.push(debt.file);
    if (debt.format) totals.format -= 1;
    for (const n of debt.lint.values()) totals.lint -= n;
    for (const n of debt.types.values()) totals.types -= n;
    if (debt.architecture) totals.architecture -= 1;
  }

  const overall = totals.format + totals.lint + totals.types + totals.architecture;
  if (overall === 0) return "No remaining debt: every baseline is empty.\n";

  const sorted = [...files.values()].sort((a, b) => b.total - a.total || compare(a.file, b.file));
  const lines: string[] = [];
  for (const debt of sorted) {
    const links =
      debt.links.length > 0 ? `, also reached as ${[...debt.links].sort(compare).join(", ")}` : "";
    lines.push(`${debt.file} (${String(debt.total)}${links})`);
    if (debt.format) lines.push("  format: not yet formatted");
    if (debt.lint.size > 0) lines.push(`  lint: ${countedRules(debt.lint)}`);
    if (debt.types.size > 0) lines.push(`  types: ${countedRules(debt.types)}`);
    if (debt.architecture) lines.push("  architecture: legacy module outside the layers");
  }
  lines.push(
    "",
    "Totals:",
    `  format: ${String(totals.format)}`,
    `  lint: ${String(totals.lint)}`,
    `  types: ${String(totals.types)}`,
    `  architecture: ${String(totals.architecture)}`,
    `  overall: ${String(overall)}`,
    "",
  );
  return lines.join("\n");
}
