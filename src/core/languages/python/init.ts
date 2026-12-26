import { join } from "node:path";
import { adoptionCheckSection, type UsualCauses } from "../../adoption-check.ts";
import { existingPaths, type WrittenFile, writtenFileLists } from "../../adoption-docs.ts";
import { readProjectSettings, runCheckSteps, type StepResult } from "../../check.ts";
import { withWarnings, writeWarnings } from "../../ignored-files.ts";
import { recordWrites, refusedResult, type UndoRecorder } from "../../init-undo.ts";
import { failureDetail } from "../../failure-detail.ts";
import { indentOf, jsonObject, Refusal, type InitResult } from "../../init-support.ts";
import type { Ports } from "../../ports.ts";
import { initFolder, type ProjectLocation } from "../../project-folder.ts";
import { serializeSettings } from "../../settings.ts";
import { uncommittedChangesProblem } from "../../uncommitted-changes.ts";
import { pythonAdoptionDocs } from "./docs.ts";
import { dependencyGroupLine, generateNumenorDir } from "./kit-files.ts";
import { pythonKit } from "./kit.ts";
import { findLegacyModules } from "./placement.ts";
import { recordBaselines, ToolFailure, type BaselineCounts } from "./ratchet.ts";
import type { PythonSettings } from "./settings.ts";
import { appendTable, getKey, hasTable, hasTableOrChild, insertLine } from "./toml-text.ts";

const REQUIRED_FLAGS =
  "--python --pattern hexagonal --package <name>, --typescript --pattern hexagonal, or --java --pattern hexagonal --package <base>";
const PACKAGE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RUFF_EXTEND = '".numenor/ruff.toml"';
const PYRIGHT_EXTENDS = '".numenor/basedpyright.toml"';
const REQUIRES_PYTHON = '">=3.12"';

interface InitOptions {
  readonly package: string;
  readonly baseBranch: string;
}

function parseArgs(args: readonly string[]): InitOptions {
  let python = false;
  const values = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg === "--python") {
      python = true;
      continue;
    }
    const [flag = "", inline] = arg.split(/=(.*)/s, 2);
    if (flag !== "--pattern" && flag !== "--package" && flag !== "--base-branch") {
      throw new Refusal(`unknown argument: ${arg}\nrequired flags: ${REQUIRED_FLAGS}`);
    }
    const value = inline ?? args[++i];
    if (value === undefined) throw new Refusal(`${flag} needs a value`);
    values.set(flag, value);
  }
  const missing = [
    python ? undefined : "--python",
    values.has("--pattern") ? undefined : "--pattern",
    values.has("--package") ? undefined : "--package",
  ].filter((flag) => flag !== undefined);
  if (missing.length > 0) {
    throw new Refusal(`missing ${missing.join(", ")}\nrequired flags: ${REQUIRED_FLAGS}`);
  }
  const pattern = values.get("--pattern");
  if (pattern !== "hexagonal") {
    throw new Refusal(`unsupported pattern "${pattern ?? ""}": v1 has only "hexagonal"`);
  }
  const name = values.get("--package") ?? "";
  if (!PACKAGE_NAME.test(name)) {
    throw new Refusal(
      `"${name}" is not a valid Python package name (letters, digits, underscores)`,
    );
  }
  return { package: name, baseBranch: values.get("--base-branch") ?? "main" };
}

function checkedExtend(current: string | undefined, wanted: string, where: string): boolean {
  if (current === undefined) return true;
  if (current === wanted) return false;
  throw new Refusal(`${where} already extends ${current}; it can extend only the kit's preset`);
}

function detectUnmanagedConfigs(ports: Ports, root: string, pyproject: string): string[] {
  const found: string[] = [];
  for (const file of ["mypy.ini", ".mypy.ini", ".flake8", ".pylintrc", "pylintrc", ".isort.cfg"]) {
    if (ports.fs.exists(join(root, file))) found.push(file);
  }
  for (const tool of ["mypy", "black", "isort", "pylint", "flake8", "pyright"]) {
    if (hasTableOrChild(pyproject, `tool.${tool}`)) found.push(`[tool.${tool}] in pyproject.toml`);
  }
  return found;
}

function pythonMinor(version: string): number | undefined {
  const match = /^(\d+)\.(\d+)/.exec(version.trim());
  if (match === null) return undefined;
  return Number(match[1]) > 3 ? Infinity : Number(match[2]);
}

function checkEnvironment(ports: Ports, root: string): void {
  const uncommitted = uncommittedChangesProblem(ports, root);
  if (uncommitted !== undefined) throw new Refusal(uncommitted);
  if (ports.runner.run("uv", ["--version"], root).exitCode !== 0) {
    throw new Refusal(
      "uv is not installed or not on PATH; install it from https://docs.astral.sh/uv/",
    );
  }
  const python = ports.runner.run("uv", ["python", "find", "--show-version"], root);
  const minor = python.exitCode === 0 ? pythonMinor(python.stdout) : undefined;
  if (minor === undefined) {
    throw new Refusal(
      "uv found no Python interpreter for this project; Python 3.12 or newer is required",
    );
  }
  if (minor < 12) {
    throw new Refusal(
      `the project's Python is ${python.stdout.trim()}; Python 3.12 or newer is required`,
    );
  }
}

interface Plan {
  readonly files: Map<string, string>;
  readonly leftAlone: string[];
  readonly notes: string[];
  readonly legacyModules: number;
}

function planPyproject(
  ports: Ports,
  root: string,
  options: InitOptions,
  plan: Plan,
  ruffInPyproject: boolean,
  pyrightInPyproject: boolean,
): string {
  const path = join(root, "pyproject.toml");
  const existing = ports.fs.exists(path);
  let text = existing ? ports.fs.readText(path) : "";
  if (!hasTable(text, "project")) {
    text = appendTable(text, "project", [
      `name = ${JSON.stringify(options.package)}`,
      'version = "0.0.0"',
      `requires-python = ${REQUIRES_PYTHON}`,
    ]);
  } else if (getKey(text, "project", "requires-python") === undefined) {
    text = insertLine(text, "project", `requires-python = ${REQUIRES_PYTHON}`);
  }
  const group = dependencyGroupLine(pythonKit(ports));
  if (hasTable(text, "dependency-groups")) {
    if (getKey(text, "dependency-groups", "numenor") !== undefined) {
      throw new Refusal("pyproject.toml already has a `numenor` dependency group");
    }
    text = insertLine(text, "dependency-groups", group);
  } else {
    text = appendTable(text, "dependency-groups", [group]);
  }
  if (
    ruffInPyproject &&
    checkedExtend(getKey(text, "tool.ruff", "extend"), RUFF_EXTEND, "[tool.ruff]")
  ) {
    text = insertLine(text, "tool.ruff", `extend = ${RUFF_EXTEND}`);
  }
  if (pyrightInPyproject) {
    const current = getKey(text, "tool.basedpyright", "extends");
    if (checkedExtend(current, PYRIGHT_EXTENDS, "[tool.basedpyright]")) {
      text = insertLine(text, "tool.basedpyright", `extends = ${PYRIGHT_EXTENDS}`);
    }
  }
  plan.files.set("pyproject.toml", text);
  if (!existing) plan.notes.push("created a minimal pyproject.toml");
  return text;
}

function planToolConfigs(ports: Ports, root: string, options: InitOptions, plan: Plan): void {
  const ruffFile = [".ruff.toml", "ruff.toml"].find((file) => ports.fs.exists(join(root, file)));
  const pyrightFile = "pyrightconfig.json";
  const pyrightJson = ports.fs.exists(join(root, pyrightFile));
  const pyproject = planPyproject(ports, root, options, plan, ruffFile === undefined, !pyrightJson);
  if (ruffFile !== undefined) {
    const text = ports.fs.readText(join(root, ruffFile));
    if (checkedExtend(getKey(text, undefined, "extend"), RUFF_EXTEND, ruffFile)) {
      plan.files.set(ruffFile, insertLine(text, undefined, `extend = ${RUFF_EXTEND}`));
    }
  }
  if (pyrightJson) {
    const text = ports.fs.readText(join(root, pyrightFile));
    const config = jsonObject(text, pyrightFile);
    const wanted = JSON.parse(PYRIGHT_EXTENDS) as string;
    if (
      checkedExtend(
        config.extends === undefined ? undefined : JSON.stringify(config.extends),
        PYRIGHT_EXTENDS,
        pyrightFile,
      )
    ) {
      const next = { ...config, extends: wanted };
      plan.files.set(pyrightFile, `${JSON.stringify(next, null, indentOf(text))}\n`);
    }
  }
  plan.leftAlone.push(...detectUnmanagedConfigs(ports, root, pyproject));
}

function planPackageJson(ports: Ports, root: string, plan: Plan): void {
  const path = join(root, "package.json");
  if (!ports.fs.exists(path)) {
    const created = { private: true, scripts: { check: "numenor check" } };
    plan.files.set("package.json", `${JSON.stringify(created, null, 2)}\n`);
    plan.notes.push(
      "created a minimal package.json; install the kit with `npm install -D --save-exact @fredericogon/numenor`",
    );
    return;
  }
  const text = ports.fs.readText(path);
  const config = jsonObject(text, "package.json");
  const scripts = config.scripts;
  const current =
    typeof scripts === "object" && scripts !== null ? (scripts as Record<string, unknown>) : {};
  if (current.check === "numenor check") return;
  if (current.check !== undefined) {
    plan.leftAlone.push('package.json "check" script (it is not "numenor check"; set it yourself)');
    return;
  }
  const next = { ...config, scripts: { ...current, check: "numenor check" } };
  const trailing = text.endsWith("\n") ? "\n" : "";
  plan.files.set("package.json", `${JSON.stringify(next, null, indentOf(text))}${trailing}`);
}

function layerFiles(settings: PythonSettings): [string, string][] {
  const base = settings.packageRoot === "src" ? `src/${settings.package}` : settings.package;
  const layers = ["core", "adapters", "entrypoints"].map((layer) => `${base}/${layer}/__init__.py`);
  return [`${base}/__init__.py`, ...layers].map((path) => [path, ""]);
}

function planInit(ports: Ports, root: string, options: InitOptions, kitVersion: string): Plan {
  if (ports.fs.exists(join(root, "numenor.json"))) {
    throw new Refusal("numenor.json exists: this project has already adopted the kit");
  }
  const packageRoot = ports.fs.isDirectory(join(root, "src")) ? "src" : ".";
  const legacyModules = findLegacyModules(ports.fs, root, {
    package: options.package,
    packageRoot,
  });
  const plan: Plan = {
    files: new Map(),
    leftAlone: [],
    notes: [],
    legacyModules: legacyModules.length,
  };
  const settings: PythonSettings = {
    version: 1,
    language: "python",
    pattern: "hexagonal",
    package: options.package,
    packageRoot,
    baseBranch: options.baseBranch,
    legacyModules,
  };
  planToolConfigs(ports, root, options, plan);
  planPackageJson(ports, root, plan);
  const generated = generateNumenorDir(kitVersion, pythonKit(ports), settings);
  for (const [path, text] of Object.entries(generated)) plan.files.set(path, text);
  plan.files.set("numenor.json", serializeSettings(settings));
  for (const [path, text] of layerFiles(settings)) {
    if (!ports.fs.exists(join(root, path))) plan.files.set(path, text);
  }
  return plan;
}

const USUAL_CAUSES: UsualCauses = new Map([
  [
    "pytest",
    [
      "dependencies not declared in pyproject.toml `dependencies`, so tests cannot import them",
      "a missing [tool.pytest.ini_options] pythonpath, when tests import modules from folders that are not packages",
    ],
  ],
]);

function summary(
  plan: Plan,
  counts: BaselineCounts,
  docs: readonly WrittenFile[],
  existedBefore: ReadonlySet<string>,
  checkResults: readonly StepResult[],
  location: ProjectLocation,
): string {
  const lines = [
    "Númenor adopted.",
    ...writtenFileLists(
      [...plan.files.keys(), ...docs.map((doc) => doc.path), "uv.lock"],
      existedBefore,
    ),
  ];
  lines.push(
    "",
    "Baselines recorded (existing violations, which may only shrink):",
    `  lint: ${String(counts.lint)} (file, rule) entries in lint.extend-per-file-ignores`,
    `  format: ${String(counts.format)} files in format.exclude`,
    `  types: ${String(counts.types)} entries in .basedpyright/baseline.json`,
    `  architecture: ${String(plan.legacyModules)} legacy modules in numenor.json`,
  );
  lines.push("", ...adoptionCheckSection(checkResults, USUAL_CAUSES, location));
  if (plan.notes.length > 0) lines.push("", ...plan.notes);
  if (plan.leftAlone.length > 0) {
    lines.push("", "Found and left alone (remove or keep them knowingly):");
    lines.push(...plan.leftAlone.map((item) => `  ${item}`));
  }
  const replaced = docs.find((doc) => doc.replacedSection === true);
  if (replaced !== undefined) {
    lines.push(
      "",
      `Replaced the existing "Coding standards" section in ${replaced.path} with the kit's.`,
      "The old text is in the diff; move anything project-specific into docs/coding-standards.md.",
    );
  }
  lines.push(
    "",
    "Next:",
    "  1. Remove rules from docs/coding-standards.md that repeat the kit (the check enforces them).",
    "  2. Review the changes.",
    "  3. Commit them.",
    "",
  );
  return lines.join("\n");
}

function runPythonInit(
  args: readonly string[],
  cwd: string,
  kitVersion: string,
  ports: Ports,
  undo: UndoRecorder,
): InitResult {
  const options = parseArgs(args);
  const location = initFolder(ports, cwd);
  if (location === undefined) throw new Refusal("not inside a git repository");
  const root = location.folder;
  checkEnvironment(ports, root);
  const plan = planInit(ports, root, options, kitVersion);
  const existedBefore = existingPaths(ports, root, [...plan.files.keys(), "uv.lock"]);
  for (const [path, text] of plan.files) ports.fs.writeText(join(root, path), text);
  undo.note(join(root, "uv.lock"));
  const lock = ports.runner.run("uv", ["lock"], root);
  if (lock.exitCode !== 0) {
    throw new Refusal(
      `the files were written, but \`uv lock\` failed:\n${failureDetail("uv", lock)}`,
    );
  }
  let counts: BaselineCounts;
  try {
    counts = recordBaselines(ports, root);
  } catch (error) {
    if (error instanceof ToolFailure) {
      throw new Refusal(
        `the files were written, but the baselines could not be recorded: ${error.message}`,
      );
    }
    throw error;
  }
  const docs = pythonAdoptionDocs(ports, location, options.package, plan.legacyModules, counts);
  for (const path of existingPaths(
    ports,
    root,
    docs.map((doc) => doc.path),
  )) {
    existedBefore.add(path);
  }
  for (const doc of docs) ports.fs.writeText(join(root, doc.path), doc.text);
  const settings = readProjectSettings(ports, root);
  if (typeof settings === "string") throw new Refusal(`the files were written, but ${settings}`);
  const { results } = runCheckSteps(location, kitVersion, settings, undo.unwrapped);
  const warnings = writeWarnings(ports, root, undo.written());
  return {
    exitCode: 0,
    stdout: `\n${withWarnings(summary(plan, counts, docs, existedBefore, results, location), warnings)}`,
    stderr: "",
  };
}

export function initPython(
  args: readonly string[],
  cwd: string,
  kitVersion: string,
  ports: Ports,
): InitResult {
  const location = initFolder(ports, cwd);
  const undo = location === undefined ? undefined : recordWrites(ports, location);
  try {
    if (undo === undefined) throw new Refusal("not inside a git repository");
    return runPythonInit(args, cwd, kitVersion, undo.ports, undo);
  } catch (error) {
    if (error instanceof Refusal) return refusedResult(error.message, undo);
    throw error;
  }
}
