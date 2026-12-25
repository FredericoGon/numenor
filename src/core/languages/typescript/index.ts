import { join } from "node:path";
import { hasCommonSettings, INCOMPLETE_SETTINGS } from "../../settings.ts";
import { isRecord } from "../../toml-parse.ts";
import type { Ports } from "../../ports.ts";
import type { Language, Step } from "../language.ts";
import {
  ancestorGitignores,
  findStaleTypescript,
  parseTscOutput,
  readTypescriptTypeBaseline,
  runEslintStep,
  shrinkTypescriptBaselines,
  uncoveredErrors,
  uncoveredTscLines,
} from "./baselines.ts";
import { typescriptDebt } from "./debt.ts";
import { initTypescript } from "./init.ts";
import { generateTypescriptNumenorDir } from "./kit-files.ts";
import { typescriptKit } from "./kit.ts";
import { typescriptLooseningFindings } from "./loosening.ts";
import { checkTypescriptPlacement } from "./placement.ts";
import { serializeTypescriptSettings, type TypescriptSettings } from "./settings.ts";
import { upgradeTypescript } from "./upgrade.ts";

const NPX = ["--no-install"];

const ESLINT_NAME = "eslint";
const TSC_NAME = "tsc --noEmit";

/** The tool steps of the check for a TypeScript project, in the order they run. */
export const TYPESCRIPT_STEPS: readonly Step[] = [
  { name: "prettier --check", tool: "npx", args: [...NPX, "prettier", "--check", "."] },
  {
    // Default args when there is no suppressions file; `runStep` switches to `--prune-suppressions`
    // on a temporary copy when `eslint-suppressions.json` exists.
    name: ESLINT_NAME,
    tool: "npx",
    args: [...NPX, "eslint", ".", "--pass-on-unpruned-suppressions"],
  },
  {
    name: TSC_NAME,
    tool: "npx",
    args: [...NPX, "tsc", "--noEmit", "--pretty", "false", "-p", ".numenor/tsconfig.json"],
  },
  { name: "depcruise", tool: "npx", args: [...NPX, "depcruise", "src"] },
  { name: "npm test", tool: "npm", args: ["test"] },
];

/**
 * The TypeScript steps for the project at `root`. Naming any ignore file stops Prettier reading
 * its defaults, so the project's own `.gitignore` and `.prettierignore` are named too.
 */
function typescriptSteps(ports: Ports, root: string): readonly Step[] {
  const ancestors = ancestorGitignores(ports, root);
  if (ancestors.length === 0) return TYPESCRIPT_STEPS;
  const ignores = ["--ignore-path", ".gitignore", "--ignore-path", ".prettierignore", ...ancestors];
  return TYPESCRIPT_STEPS.map((item) =>
    item.name === "prettier --check" ? { ...item, args: [...item.args, ...ignores] } : item,
  );
}

function hasTestScript(ports: Ports, root: string): boolean {
  try {
    const manifest: unknown = JSON.parse(ports.fs.readText(join(root, "package.json")));
    return isRecord(manifest) && isRecord(manifest.scripts) && "test" in manifest.scripts;
  } catch {
    return true;
  }
}

const UPGRADE_FILES = [
  "numenor.json",
  "package.json",
  "package-lock.json",
  "eslint-suppressions.json",
  ".numenor-baseline/types.json",
  ".prettierignore",
  "tsconfig.json",
];

export const typescriptLanguage: Language<TypescriptSettings> = {
  id: "typescript",
  initFlag: "--typescript",

  parseSettings(parsed) {
    if (!hasCommonSettings(parsed)) return INCOMPLETE_SETTINGS;
    return parsed as unknown as TypescriptSettings;
  },
  serializeSettings: serializeTypescriptSettings,
  kitFiles: (ports, kitVersion, settings) =>
    generateTypescriptNumenorDir(kitVersion, typescriptKit(ports), settings),

  steps: typescriptSteps,
  skipStep(ports, root, item) {
    if (item.name !== "npm test" || hasTestScript(ports, root)) return undefined;
    return { reason: "package.json has no `test` script", detail: "no test script" };
  },
  runStep(ports, root, item) {
    if (item.name === ESLINT_NAME) return runEslintStep(ports, root, item);
    return ports.runner.run(item.tool, item.args, root);
  },
  judgeStep(ports, root, item, run) {
    let ok = (item.passCodes ?? [0]).includes(run.exitCode ?? -1);
    if (item.name !== TSC_NAME || ok) return { ok };
    // tsc exits non-zero on errors the type baseline may cover.
    const parsed = parseTscOutput(run.stdout);
    const uncovered = uncoveredErrors(readTypescriptTypeBaseline(ports, root), parsed);
    ok = uncovered.length === 0 && Object.keys(parsed).length > 0;
    if (!ok && uncovered.length > 0) {
      return {
        ok,
        lines: [`${item.name}: errors the type baseline does not cover:`],
        printedOutput: uncoveredTscLines(run.stdout, uncovered),
      };
    }
    if (ok) return { ok, lines: [`${item.name}: passed (every error is in the type baseline)`] };
    return { ok };
  },
  failureNote: () => undefined,

  staleEntries(ports, root, _settings, kind, runs) {
    const run =
      kind === "lint" ? runs.get(ESLINT_NAME) : kind === "types" ? runs.get(TSC_NAME) : undefined;
    return findStaleTypescript(ports, root, kind, run);
  },
  shrinkBaselines: shrinkTypescriptBaselines,
  debt: typescriptDebt,

  placement: (ports, root, settings) =>
    checkTypescriptPlacement(ports.fs, root, settings.legacyModules),
  describePlacement: () => ({ noun: "files", layersDir: "src" }),

  upgradeFiles: () => UPGRADE_FILES,
  looseningFindings: (ports, root, _settings, mergeBase, upgradeOnly) =>
    typescriptLooseningFindings(ports, root, mergeBase, upgradeOnly),

  init: initTypescript,
  upgrade: upgradeTypescript,
};
