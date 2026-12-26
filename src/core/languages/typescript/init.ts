import { dirname, join } from "node:path";
import { adoptionCheckSection, type UsualCauses } from "../../adoption-check.ts";
import { existingPaths, type WrittenFile, writtenFileLists } from "../../adoption-docs.ts";
import { readProjectSettings, runCheckSteps, type StepResult } from "../../check.ts";
import { withWarnings, writeWarnings } from "../../ignored-files.ts";
import { recordWrites, refusedResult, type UndoRecorder } from "../../init-undo.ts";
import { failureDetail } from "../../failure-detail.ts";
import { indentOf, jsonObject, Refusal, type InitResult } from "../../init-support.ts";
import { initFolder, type ProjectLocation } from "../../project-folder.ts";
import { findTypescriptLegacyFiles } from "./placement.ts";
import type { Ports } from "../../ports.ts";
import { serializeTypescriptSettings, type TypescriptSettings } from "./settings.ts";
import { NUMENOR_PACKAGE, uncommittedChangesProblem } from "../../uncommitted-changes.ts";
import { typescriptAdoptionDocs } from "./docs.ts";
import { typescriptKit } from "./kit.ts";
import {
  extendDependencyCruiserConfig,
  extendEslintConfig,
  extendPrettierConfig,
  spellOutInclude,
  NEW_ESLINT_CONFIG,
  NEW_PRETTIER_CONFIG,
  NEW_TSCONFIG,
} from "./configs.ts";
import {
  recordTypescriptBaselines,
  ToolFailure,
  type TypescriptBaselineCounts,
} from "./baselines.ts";
import { generateTypescriptNumenorDir } from "./kit-files.ts";

const REQUIRED_FLAGS = "--typescript --pattern hexagonal";
const LAYERS = ["core", "adapters", "entrypoints"];
const FLAT_ESLINT_EXTENSIONS = ["js", "mjs", "cjs", "ts", "mts", "cts"];
const LEGACY_ESLINT_FILES = [
  ".eslintrc",
  ".eslintrc.js",
  ".eslintrc.cjs",
  ".eslintrc.json",
  ".eslintrc.yaml",
  ".eslintrc.yml",
];
const PRETTIER_FILES = [
  ".prettierrc",
  ".prettierrc.json",
  ".prettierrc.yaml",
  ".prettierrc.yml",
  ".prettierrc.json5",
  ".prettierrc.js",
  ".prettierrc.cjs",
  ".prettierrc.mjs",
  ".prettierrc.toml",
  "prettier.config.js",
  "prettier.config.mjs",
  "prettier.config.cjs",
  "prettier.config.ts",
  "prettier.config.mts",
  "prettier.config.cts",
];
const DEPCRUISE_FILES = [
  ".dependency-cruiser.cjs",
  ".dependency-cruiser.js",
  ".dependency-cruiser.mjs",
  ".dependency-cruiser.json",
];

const TYPESCRIPT_LIMIT =
  "typescript-eslint does not support TypeScript 7 yet (TypeScript 7.0 has no programmatic API, and typescript-eslint declares `typescript <6.1`), so the preset needs TypeScript below 6.1 (ADR 0009)";

interface TypescriptOptions {
  readonly baseBranch: string;
}

interface Plan {
  readonly files: Map<string, string>;
  readonly leftAlone: string[];
  readonly notes: string[];
  readonly legacyModules: readonly string[];
}

function parseArgs(args: readonly string[]): TypescriptOptions {
  const values = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg === "--typescript") continue;
    const [flag = "", inline] = arg.split(/=(.*)/s, 2);
    if (flag !== "--pattern" && flag !== "--base-branch") {
      throw new Refusal(`unknown argument: ${arg}\nrequired flags: ${REQUIRED_FLAGS}`);
    }
    const value = inline ?? args[++i];
    if (value === undefined) throw new Refusal(`${flag} needs a value`);
    values.set(flag, value);
  }
  const pattern = values.get("--pattern");
  if (pattern === undefined) {
    throw new Refusal(`missing --pattern\nrequired flags: ${REQUIRED_FLAGS}`);
  }
  if (pattern !== "hexagonal") {
    throw new Refusal(`unsupported pattern "${pattern}": v1 has only "hexagonal"`);
  }
  return { baseBranch: values.get("--base-branch") ?? "main" };
}

/** The major and minor of the first version number in `text`, or undefined when it has none. */
function majorMinor(text: string): { major: number; minor: number } | undefined {
  const match = /(\d+)\.(\d+)/.exec(text);
  if (match === null) return undefined;
  return { major: Number(match[1]), minor: Number(match[2]) };
}

function installedTypescript(ports: Ports, location: ProjectLocation): string | undefined {
  let folder = location.folder;
  for (;;) {
    const path = join(folder, "node_modules/typescript/package.json");
    if (ports.fs.exists(path)) {
      try {
        const parsed: unknown = JSON.parse(ports.fs.readText(path));
        if (typeof parsed === "object" && parsed !== null && "version" in parsed) {
          if (typeof parsed.version === "string") return parsed.version;
        }
      } catch {
        return undefined;
      }
    }
    const parent = dirname(folder);
    if (folder === location.repoRoot || parent === folder) return undefined;
    folder = parent;
  }
}

function dependencyOf(manifest: Record<string, unknown>, name: string): string | undefined {
  for (const group of ["dependencies", "devDependencies"]) {
    const deps = manifest[group];
    if (typeof deps === "object" && deps !== null) {
      const range = (deps as Record<string, unknown>)[name];
      if (typeof range === "string") return range;
    }
  }
  return undefined;
}

function checkTypescriptVersion(
  ports: Ports,
  location: ProjectLocation,
  manifest: Record<string, unknown>,
): void {
  const declared = dependencyOf(manifest, "typescript");
  if (declared === undefined) {
    throw new Refusal("package.json does not list `typescript` in its dependencies");
  }
  const installed = installedTypescript(ports, location);
  const version = majorMinor(installed ?? declared);
  if (version === undefined) {
    throw new Refusal(
      `cannot tell the project's TypeScript version (package.json has "${declared}" and it is not installed); run \`npm install\` first`,
    );
  }
  if (version.major > 6 || (version.major === 6 && version.minor >= 1)) {
    throw new Refusal(`the project's TypeScript is ${installed ?? declared}; ${TYPESCRIPT_LIMIT}`);
  }
}

function checkEnvironment(ports: Ports, location: ProjectLocation): Record<string, unknown> {
  const root = location.folder;
  const uncommitted = uncommittedChangesProblem(ports, root);
  if (uncommitted !== undefined) throw new Refusal(uncommitted);
  const manifestPath = join(root, "package.json");
  if (!ports.fs.exists(manifestPath)) {
    throw new Refusal("there is no package.json in this folder; run `init` in the project folder");
  }
  const manifest = jsonObject(ports.fs.readText(manifestPath), "package.json");
  checkTypescriptVersion(ports, location, manifest);
  if (ports.fs.exists(join(root, "numenor.json"))) {
    throw new Refusal("numenor.json exists: this project has already adopted the kit");
  }
  return manifest;
}

function planEslint(
  ports: Ports,
  root: string,
  plan: Plan,
  manifest: Record<string, unknown>,
): void {
  const existing = FLAT_ESLINT_EXTENSIONS.map((ext) => `eslint.config.${ext}`).find((file) =>
    ports.fs.exists(join(root, file)),
  );
  if (existing === undefined) {
    const legacy = LEGACY_ESLINT_FILES.find((file) => ports.fs.exists(join(root, file)));
    const inManifest =
      manifest.eslintConfig !== undefined ? 'the "eslintConfig" in package.json' : undefined;
    const found = legacy ?? inManifest;
    if (found !== undefined) {
      throw new Refusal(
        `${found} is an ESLint config in the legacy format, which the kit cannot extend; migrate it to a flat \`eslint.config.js\` first`,
      );
    }
    plan.files.set("eslint.config.js", NEW_ESLINT_CONFIG);
    return;
  }
  if (!/\.m?js$/.test(existing)) {
    throw new Refusal(
      `${existing} is a flat ESLint config that the kit cannot extend; only \`eslint.config.js\` and \`eslint.config.mjs\` can be extended`,
    );
  }
  const text = ports.fs.readText(join(root, existing));
  const next = extendEslintConfig(text, existing);
  if (next !== text) plan.files.set(existing, next);
}

function planTsconfig(ports: Ports, root: string, plan: Plan): void {
  const path = join(root, "tsconfig.json");
  if (!ports.fs.exists(path)) {
    plan.files.set("tsconfig.json", NEW_TSCONFIG);
    plan.notes.push("created a minimal tsconfig.json; add your own options");
    return;
  }
  const text = ports.fs.readText(path);
  const next = spellOutInclude(text, "tsconfig.json");
  if (next !== text) plan.files.set("tsconfig.json", next);
}

function planPrettier(
  ports: Ports,
  root: string,
  plan: Plan,
  manifest: Record<string, unknown>,
): void {
  const existing = PRETTIER_FILES.find((file) => ports.fs.exists(join(root, file)));
  if (existing === undefined && manifest.prettier === undefined) {
    plan.files.set("prettier.config.js", NEW_PRETTIER_CONFIG);
    return;
  }
  const label = existing ?? 'the "prettier" key in package.json';
  if (existing !== undefined && /^prettier\.config\.m?js$/.test(existing)) {
    const text = ports.fs.readText(join(root, existing));
    const next = extendPrettierConfig(text);
    if (next !== undefined) {
      if (next !== text) plan.files.set(existing, next);
      return;
    }
  }
  plan.leftAlone.push(
    `${label} (it cannot extend the kit's Prettier config; set printWidth 100 yourself, or move it to prettier.config.js)`,
  );
}

function planDependencyCruiser(ports: Ports, root: string, plan: Plan): void {
  const existing = DEPCRUISE_FILES.find((file) => ports.fs.exists(join(root, file)));
  if (existing === undefined) {
    const text = `module.exports = {\n  extends: "./.numenor/dependency-cruiser.cjs",\n};\n`;
    plan.files.set(".dependency-cruiser.cjs", text);
    return;
  }
  const text = ports.fs.readText(join(root, existing));
  const next = extendDependencyCruiserConfig(text, existing);
  if (next !== text) plan.files.set(existing, next);
}

function planPackageJson(
  ports: Ports,
  root: string,
  plan: Plan,
  manifest: Record<string, unknown>,
): void {
  const text = ports.fs.readText(join(root, "package.json"));
  const kit = typescriptKit(ports);
  const dev =
    typeof manifest.devDependencies === "object" && manifest.devDependencies !== null
      ? (manifest.devDependencies as Record<string, unknown>)
      : {};
  const devDependencies = Object.fromEntries(
    Object.entries({ ...dev, ...kit.versions }).sort(([a], [b]) => a.localeCompare(b, "en")),
  );
  const scripts =
    typeof manifest.scripts === "object" && manifest.scripts !== null
      ? (manifest.scripts as Record<string, unknown>)
      : {};
  let nextScripts: Record<string, unknown> = scripts;
  if (scripts.check === undefined) nextScripts = { ...scripts, check: "numenor check" };
  else if (scripts.check !== "numenor check") {
    plan.leftAlone.push('package.json "check" script (it is not "numenor check"; set it yourself)');
  }
  const next = { ...manifest, devDependencies, scripts: nextScripts };
  const trailing = text.endsWith("\n") ? "\n" : "";
  plan.files.set("package.json", `${JSON.stringify(next, null, indentOf(text))}${trailing}`);
  if (dependencyOf(manifest, NUMENOR_PACKAGE) === undefined) {
    plan.notes.push(
      `install the kit with \`npm install -D --save-exact ${NUMENOR_PACKAGE}\` so that \`npm run check\` finds \`numenor\``,
    );
  }
}

function layerFiles(ports: Ports, root: string): [string, string][] {
  return LAYERS.map((layer) => `src/${layer}`)
    .filter((dir) => ports.fs.readDirectory(join(root, dir)).length === 0)
    .map((dir) => [`${dir}/.gitkeep`, ""]);
}

function planInit(
  ports: Ports,
  root: string,
  options: TypescriptOptions,
  kitVersion: string,
  manifest: Record<string, unknown>,
): Plan {
  const legacyModules = findTypescriptLegacyFiles(ports.fs, root);
  const plan: Plan = { files: new Map(), leftAlone: [], notes: [], legacyModules };
  planEslint(ports, root, plan, manifest);
  planTsconfig(ports, root, plan);
  planPrettier(ports, root, plan, manifest);
  planDependencyCruiser(ports, root, plan);
  planPackageJson(ports, root, plan, manifest);
  const settings: TypescriptSettings = {
    version: 1,
    language: "typescript",
    pattern: "hexagonal",
    baseBranch: options.baseBranch,
    legacyModules,
  };
  const generated = generateTypescriptNumenorDir(kitVersion, typescriptKit(ports), settings);
  for (const [path, text] of Object.entries(generated)) plan.files.set(path, text);
  plan.files.set("numenor.json", serializeTypescriptSettings(settings));
  for (const [path, text] of layerFiles(ports, root)) plan.files.set(path, text);
  return plan;
}

const USUAL_CAUSES: UsualCauses = new Map([
  ["eslint", ["an ESLint config that does not parse the project's files with the kit's tsconfig"]],
  ["npm test", ["dependencies that `npm install` did not install, or a `test` script that fails"]],
]);

function recordBaselinesOrRefuse(ports: Ports, root: string): TypescriptBaselineCounts {
  try {
    return recordTypescriptBaselines(ports, root);
  } catch (error) {
    if (error instanceof ToolFailure) {
      throw new Refusal(
        `the files were written, but the baselines could not be recorded: ${error.message}`,
      );
    }
    throw error;
  }
}

function summary(
  plan: Plan,
  docs: readonly WrittenFile[],
  counts: TypescriptBaselineCounts,
  existedBefore: ReadonlySet<string>,
  checkResults: readonly StepResult[],
  location: ProjectLocation,
): string {
  const lines = [
    "Númenor adopted (TypeScript).",
    ...writtenFileLists(
      [...plan.files.keys(), ...docs.map((doc) => doc.path), "package-lock.json"],
      existedBefore,
    ),
    "",
    `Architecture: ${String(plan.legacyModules.length)} legacy modules in numenor.json.`,
    `Baselines: ${String(counts.lint)} lint violations, ${String(counts.format)} unformatted files, ${String(counts.types)} type errors.`,
    "",
    ...adoptionCheckSection(checkResults, USUAL_CAUSES, location),
  ];
  if (plan.notes.length > 0) lines.push("", ...plan.notes);
  if (plan.leftAlone.length > 0) {
    lines.push("", "Found and left alone (remove or keep them knowingly):");
    lines.push(...plan.leftAlone.map((item) => `  ${item}`));
  }
  lines.push("", "Next: review the changes and commit them.", "");
  return lines.join("\n");
}

function runTypescriptInit(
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
  const manifest = checkEnvironment(ports, location);
  const plan = planInit(ports, root, options, kitVersion, manifest);
  const existedBefore = existingPaths(ports, root, [...plan.files.keys(), "package-lock.json"]);
  for (const [path, text] of plan.files) ports.fs.writeText(join(root, path), text);
  const docs = typescriptAdoptionDocs(ports, location, plan.legacyModules.length);
  for (const path of existingPaths(
    ports,
    root,
    docs.map((doc) => doc.path),
  )) {
    existedBefore.add(path);
  }
  for (const doc of docs) ports.fs.writeText(join(root, doc.path), doc.text);
  undo.note(join(root, "package-lock.json"));
  const install = ports.runner.run("npm", ["install"], root);
  if (install.exitCode !== 0) {
    throw new Refusal(
      `the files were written, but \`npm install\` failed:\n${failureDetail("npm", install)}`,
    );
  }
  const counts = recordBaselinesOrRefuse(ports, root);
  const settings = readProjectSettings(ports, root);
  if (typeof settings === "string") throw new Refusal(`the files were written, but ${settings}`);
  const { results } = runCheckSteps(location, kitVersion, settings, undo.unwrapped);
  const warnings = writeWarnings(ports, root, undo.written());
  return {
    exitCode: 0,
    stdout: `\n${withWarnings(summary(plan, docs, counts, existedBefore, results, location), warnings)}`,
    stderr: "",
  };
}

export function initTypescript(
  args: readonly string[],
  cwd: string,
  kitVersion: string,
  ports: Ports,
): InitResult {
  const location = initFolder(ports, cwd);
  const undo = location === undefined ? undefined : recordWrites(ports, location);
  try {
    if (undo === undefined) throw new Refusal("not inside a git repository");
    return runTypescriptInit(args, cwd, kitVersion, undo.ports, undo);
  } catch (error) {
    if (error instanceof Refusal) return refusedResult(error.message, undo);
    throw error;
  }
}
