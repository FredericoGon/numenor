import { join } from "node:path";
import { failureSummaryLine } from "../../failure-detail.ts";
import { hasCommonSettings, INCOMPLETE_SETTINGS, serializeSettings } from "../../settings.ts";
import type { Language, Step } from "../language.ts";
import { pythonDebt } from "./debt.ts";
import { initPython } from "./init.ts";
import { generateNumenorDir } from "./kit-files.ts";
import { pythonKit } from "./kit.ts";
import { pythonLoosenings } from "./loosening.ts";
import { checkModulePlacement, parseImportLinterOutput } from "./placement.ts";
import { findStale, shrinkBaselines } from "./ratchet.ts";
import type { PythonSettings } from "./settings.ts";
import { upgradePython } from "./upgrade.ts";

/** pytest's exit code when it finds no tests: a project may not have any yet. */
const NO_TESTS_COLLECTED = 5;

const UV_PREFIX = ["run", "--group", "numenor"];

function step(name: string, ...args: string[]): Step {
  return { name, tool: "uv", args: [...UV_PREFIX, name, ...args] };
}

/** The tool steps of the check, in the order they run. */
export const PYTHON_STEPS: readonly Step[] = [
  { ...step("ruff", "format", "--check"), name: "ruff format --check" },
  { ...step("ruff", "check"), name: "ruff check" },
  step("basedpyright"),
  step("lint-imports", "--config", ".numenor/importlinter.toml"),
  {
    // `python -m` puts the project root on the import path, which importlib mode does not.
    name: "pytest",
    tool: "uv",
    args: [
      ...UV_PREFIX,
      ...["python", "-m", "pytest", "-o", "strict=true", "--import-mode=importlib"],
      ...["-ra", "--cov", "--cov-branch"],
    ],
    passCodes: [0, NO_TESTS_COLLECTED],
  },
];

const UPGRADE_FILES = [
  "numenor.json",
  ".basedpyright/baseline.json",
  "package.json",
  "package-lock.json",
  "pyproject.toml",
  "uv.lock",
];

export const pythonLanguage: Language<PythonSettings> = {
  id: "python",
  initFlag: "--python",

  parseSettings(parsed) {
    if (typeof parsed.package !== "string" || !hasCommonSettings(parsed))
      return INCOMPLETE_SETTINGS;
    return parsed as unknown as PythonSettings;
  },
  serializeSettings,
  kitFiles: (ports, kitVersion, settings) =>
    generateNumenorDir(kitVersion, pythonKit(ports), settings),

  steps: () => PYTHON_STEPS,
  skipStep: () => undefined,
  judgeStep: (_ports, _root, item, run) => ({
    ok: (item.passCodes ?? [0]).includes(run.exitCode ?? -1),
  }),
  failureNote(item, run) {
    if (item.name !== "lint-imports") return undefined;
    const parsed = parseImportLinterOutput(run.stdout);
    if (parsed.brokenContracts.length > 0) {
      return `broken — ${parsed.brokenContracts.map((c) => c.name).join("; ")}`;
    }
    return parsed.error ?? failureSummaryLine(item.tool, run);
  },

  staleEntries: (ports, root, _settings, kind) => findStale(ports, root, kind),
  shrinkBaselines,
  debt: pythonDebt,

  placement: (ports, root, settings) => checkModulePlacement(ports.fs, root, settings),
  describePlacement: (settings) => ({ noun: "modules", layersDir: settings.package }),

  upgradeFiles(ports, root) {
    // a standalone Ruff config holds the lint and format baselines in place of pyproject.toml
    const ruffFile = [".ruff.toml", "ruff.toml"].find((file) => ports.fs.exists(join(root, file)));
    return ruffFile === undefined ? UPGRADE_FILES : [...UPGRADE_FILES, ruffFile];
  },
  looseningFindings: (ports, root, settings, mergeBase, upgradeOnly) =>
    pythonLoosenings(ports, root, settings.baseBranch, mergeBase, upgradeOnly),

  init: initPython,
  upgrade: upgradePython,
};
