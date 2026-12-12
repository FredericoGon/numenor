import { join } from "node:path";
import { ruffConfigFor, readRuffBaselines } from "./ruff-config.ts";
import type { Ports } from "./ports.ts";
import { readTypeBaseline, typeKey } from "./ratchet.ts";
import type { Settings } from "./settings.ts";

interface FileDebt {
  readonly file: string;
  format: boolean;
  readonly lint: string[];
  readonly types: Map<string, number>;
  architecture: boolean;
  total: number;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The file a dotted module name stands for, so its architecture entry sits with its other debt. */
function moduleFile(ports: Ports, root: string, settings: Settings, module: string): string {
  const base = [settings.packageRoot === "src" ? "src" : "", ...module.split(".")]
    .filter((part) => part !== "")
    .join("/");
  for (const candidate of [`${base}.py`, `${base}/__init__.py`]) {
    if (ports.fs.exists(join(root, candidate))) return candidate;
  }
  return module;
}

/** Everything the baselines still record, grouped by file, biggest debts first, with totals. */
export function debtReport(ports: Ports, root: string, settings: Settings): string {
  const files = new Map<string, FileDebt>();
  const entry = (file: string): FileDebt => {
    let debt = files.get(file);
    if (debt === undefined) {
      debt = { file, format: false, lint: [], types: new Map(), architecture: false, total: 0 };
      files.set(file, debt);
    }
    return debt;
  };
  const totals = { format: 0, lint: 0, types: 0, architecture: 0 };

  const ruff = readRuffBaselines(ports, root, ruffConfigFor(ports, root));
  for (const file of ruff.format) {
    const debt = entry(file);
    debt.format = true;
    debt.total += 1;
    totals.format += 1;
  }
  for (const [file, rules] of ruff.lint) {
    const debt = entry(file);
    for (const rule of rules) debt.lint.push(rule);
    debt.total += rules.length;
    totals.lint += rules.length;
  }
  for (const [key, entries] of Object.entries(readTypeBaseline(ports, root).files)) {
    const debt = entry(typeKey(key));
    for (const item of entries) debt.types.set(item.code, (debt.types.get(item.code) ?? 0) + 1);
    debt.total += entries.length;
    totals.types += entries.length;
  }
  for (const module of settings.legacyModules) {
    const debt = entry(moduleFile(ports, root, settings, module));
    debt.architecture = true;
    debt.total += 1;
    totals.architecture += 1;
  }

  const overall = totals.format + totals.lint + totals.types + totals.architecture;
  if (overall === 0) return "No remaining debt: every baseline is empty.\n";

  const sorted = [...files.values()].sort((a, b) => b.total - a.total || compare(a.file, b.file));
  const lines: string[] = [];
  for (const debt of sorted) {
    lines.push(`${debt.file} (${String(debt.total)})`);
    if (debt.format) lines.push("  format: not yet formatted");
    if (debt.lint.length > 0) lines.push(`  lint: ${[...debt.lint].sort(compare).join(", ")}`);
    if (debt.types.size > 0) {
      const rules = [...debt.types].sort(([a], [b]) => compare(a, b));
      const text = rules.map(([rule, n]) => (n > 1 ? `${rule} (${String(n)})` : rule));
      lines.push(`  types: ${text.join(", ")}`);
    }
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
