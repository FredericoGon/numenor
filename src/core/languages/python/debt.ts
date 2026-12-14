import { join } from "node:path";
import type { Ports } from "../../ports.ts";
import type { DebtSink } from "../language.ts";
import { ruffConfigFor, readRuffBaselines } from "./ruff-config.ts";
import { readTypeBaseline, typeKey } from "./ratchet.ts";
import type { PythonSettings } from "./settings.ts";

/** The file a dotted module name stands for, so its architecture entry sits with its other debt. */
function moduleFile(ports: Ports, root: string, settings: PythonSettings, module: string): string {
  const base = [settings.packageRoot === "src" ? "src" : "", ...module.split(".")]
    .filter((part) => part !== "")
    .join("/");
  for (const candidate of [`${base}.py`, `${base}/__init__.py`]) {
    if (ports.fs.exists(join(root, candidate))) return candidate;
  }
  return module;
}

/** What the Ruff and basedpyright baselines and the legacy modules still hold. */
export function pythonDebt(
  ports: Ports,
  root: string,
  settings: PythonSettings,
  sink: DebtSink,
): void {
  const ruff = readRuffBaselines(ports, root, ruffConfigFor(ports, root));
  for (const file of ruff.format) sink.format(file);
  for (const [file, rules] of ruff.lint) {
    for (const rule of rules) sink.lint(file, rule, 1);
  }
  for (const [key, entries] of Object.entries(readTypeBaseline(ports, root).files)) {
    for (const item of entries) sink.types(typeKey(key), item.code, 1);
  }
  for (const module of settings.legacyModules) {
    sink.architecture(moduleFile(ports, root, settings, module));
  }
}
