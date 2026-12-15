import type { Ports } from "../../ports.ts";
import type { DebtSink } from "../language.ts";
import { readJavaFormatBaseline, readJavaLintBaseline } from "./baselines.ts";
import type { JavaSettings } from "./settings.ts";

/** What the Java format and lint baselines and the legacy modules still hold. */
export function javaDebt(ports: Ports, root: string, settings: JavaSettings, sink: DebtSink): void {
  for (const file of readJavaFormatBaseline(ports, root)) sink.format(file);
  for (const [file, rules] of Object.entries(readJavaLintBaseline(ports, root))) {
    for (const [rule, count] of Object.entries(rules)) sink.lint(file, rule, count);
  }
  for (const file of settings.legacyModules) sink.architecture(file);
}
