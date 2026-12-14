import type { Ports } from "../../ports.ts";
import type { DebtSink } from "../language.ts";
import {
  readTypescriptFormatBaseline,
  readTypescriptLintBaseline,
  readTypescriptTypeBaseline,
} from "./baselines.ts";
import type { TypescriptSettings } from "./settings.ts";

/** What the ESLint, Prettier and type baselines and the legacy files still hold. */
export function typescriptDebt(
  ports: Ports,
  root: string,
  settings: TypescriptSettings,
  sink: DebtSink,
): void {
  for (const file of readTypescriptFormatBaseline(ports, root)) sink.format(file);
  for (const [file, rules] of Object.entries(readTypescriptLintBaseline(ports, root))) {
    for (const [rule, count] of Object.entries(rules)) sink.lint(file, rule, count);
  }
  for (const [file, codes] of Object.entries(readTypescriptTypeBaseline(ports, root))) {
    for (const [code, count] of Object.entries(codes)) sink.types(file, code, count);
  }
  for (const file of settings.legacyModules) sink.architecture(file);
}
