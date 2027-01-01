import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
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
import { NUMENOR_PACKAGE, uncommittedChangesProblem } from "../../uncommitted-changes.ts";
import { JavaToolFailure, recordJavaBaselines, type JavaBaselineCounts } from "./baselines.ts";
import { JAVA_STEP_NAMES, mavenCommand } from "./check.ts";
import { javaAdoptionDocs } from "./docs.ts";
import { generateJavaNumenorDir } from "./kit-files.ts";
import { javaKit } from "./kit.ts";
import { findJavaLegacyFiles, JAVA_LAYERS } from "./placement.ts";
import {
  findClasspathOnlyProcessor,
  hasModulesElement,
  insertMarkedProfile,
  renderPomProfile,
} from "./pom-text.ts";
import { isValidJavaPackage, javaPackagePath, type JavaSettings } from "./settings.ts";

const REQUIRED_FLAGS = "--java --pattern hexagonal --package <base>";
const MIN_JDK_MAJOR = 21;
const JSPECIFY_SNIPPET = [
  "<dependency>",
  "    <groupId>org.jspecify</groupId>",
  "    <artifactId>jspecify</artifactId>",
  "    <version>1.0.1</version>",
  "</dependency>",
].join("\n");

interface JavaInitOptions {
  readonly package: string;
  readonly baseBranch: string;
}

interface Plan {
  readonly files: Map<string, string>;
  readonly leftAlone: string[];
  readonly notes: string[];
  readonly legacyModules: readonly string[];
}

function parseArgs(args: readonly string[]): JavaInitOptions {
  const values = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg === "--java") continue;
    const [flag = "", inline] = arg.split(/=(.*)/s, 2);
    if (flag !== "--pattern" && flag !== "--package" && flag !== "--base-branch") {
      throw new Refusal(`unknown argument: ${arg}\nrequired flags: ${REQUIRED_FLAGS}`);
    }
    const value = inline ?? args[++i];
    if (value === undefined) throw new Refusal(`${flag} needs a value`);
    values.set(flag, value);
  }
  const missing = [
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
  const basePackage = values.get("--package") ?? "";
  if (!isValidJavaPackage(basePackage)) {
    throw new Refusal(
      `"${basePackage}" is not a valid Java package name (dot-separated Java identifiers, e.g. com.myapp)`,
    );
  }
  const baseBranch = values.get("--base-branch") ?? "main";
  if (baseBranch.trim() === "") throw new Refusal("--base-branch must not be empty");
  return { package: basePackage, baseBranch };
}

function parseJdkVersion(
  output: string,
): { readonly raw: string; readonly major: number } | undefined {
  const raw = /Java version:\s*([^\s,]+)/i.exec(output)?.[1];
  if (raw === undefined) return undefined;
  const parts = raw.split(/[._-]/);
  const first = Number(parts[0]);
  if (!Number.isInteger(first) || first <= 0) return undefined;
  if (first === 1) {
    const second = Number(parts[1]);
    if (Number.isInteger(second) && second > 0) return { raw, major: second };
  }
  return { raw, major: first };
}

function checkMavenAndJdk(ports: Ports, root: string, errorProneVersion: string): string {
  const mvn = mavenCommand(ports, root);
  const run = ports.runner.run(mvn, ["--version"], root);
  if (run.exitCode !== 0) {
    if (mvn === "./mvnw") {
      throw new Refusal("./mvnw --version failed; check the project's Maven wrapper");
    }
    throw new Refusal(
      "Maven (`mvn`) is not installed or not on PATH, and this project has no `mvnw`",
    );
  }
  const jdk = parseJdkVersion(`${run.stdout}\n${run.stderr}`);
  if (jdk === undefined) {
    throw new Refusal(`cannot determine the build JDK version from \`${mvn} --version\``);
  }
  if (jdk.major < MIN_JDK_MAJOR) {
    throw new Refusal(
      `the build JDK is ${jdk.raw}; JDK ${String(MIN_JDK_MAJOR)} or newer is required because Error Prone ${errorProneVersion} needs JDK ${String(MIN_JDK_MAJOR)} to run (ADR 0013)`,
    );
  }
  return mvn;
}

const JUNIT_JUPITER = /\borg\.junit\.jupiter:junit-jupiter(?:-api)?:[^:\s]+:[^:\s]+/;
const JSPECIFY_ENTRY =
  /^\[INFO\] ([ |]*)(?:\+-|\\-) org\.jspecify:jspecify:(?:[^:\s]+:){2,3}([^:\s]+)(?=\s|$)/gm;

function checkDependencies(ports: Ports, root: string, mvn: string): void {
  const run = ports.runner.run(
    mvn,
    ["-B", "-ntp", "dependency:tree", "-Dincludes=org.junit.jupiter:*,org.jspecify:*"],
    root,
  );
  if (run.exitCode !== 0) {
    const detail = failureDetail(mvn, run);
    throw new Refusal(
      `\`${mvn} dependency:tree\` failed (exit code ${String(run.exitCode)})${detail === "" ? "" : `:\n${detail}`}`,
    );
  }
  const output = stripVTControlCharacters(run.stdout);
  if (!JUNIT_JUPITER.test(output)) {
    throw new Refusal(
      "JUnit Jupiter (`org.junit.jupiter:junit-jupiter-api`) was not found among the project's dependencies; add JUnit Jupiter before adopting Númenor",
    );
  }
  const jspecify = [...output.matchAll(JSPECIFY_ENTRY)];
  const direct = jspecify.filter(([, indent]) => indent === "");
  if (!direct.some(([, , scope]) => scope === "compile" || scope === "provided")) {
    const transitive =
      direct.length === 0 && jspecify.length > 0
        ? " The project gets it only through another library."
        : "";
    throw new Refusal(
      [
        `\`org.jspecify:jspecify\` must be a direct dependency with \`compile\` or \`provided\` scope. Plain \`mvn package\` needs it for \`@NullMarked\` on the layer packages (ADR 0012).${transitive}`,
        "Add this dependency to `pom.xml` and run `numenor init` again:",
        "",
        JSPECIFY_SNIPPET,
      ].join("\n"),
    );
  }
}

function planPackageJson(ports: Ports, root: string, plan: Plan): void {
  const path = join(root, "package.json");
  if (!ports.fs.exists(path)) {
    const created = { private: true, scripts: { check: "numenor check" } };
    plan.files.set("package.json", `${JSON.stringify(created, null, 2)}\n`);
    plan.notes.push(
      `created a minimal package.json; install the kit with \`npm install -D --save-exact ${NUMENOR_PACKAGE}\``,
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

function packageInfoText(pkg: string): string {
  return `@NullMarked\npackage ${pkg};\n\nimport org.jspecify.annotations.NullMarked;\n`;
}

function layerFiles(ports: Ports, root: string, basePackage: string): [string, string][] {
  const basePath = javaPackagePath(basePackage);
  return JAVA_LAYERS.map((layer) => {
    const path = `src/main/java/${basePath}/${layer}/package-info.java`;
    return [path, packageInfoText(`${basePackage}.${layer}`)] as [string, string];
  }).filter(([path]) => !ports.fs.exists(join(root, path)));
}

const USUAL_CAUSES: UsualCauses = new Map([
  [
    JAVA_STEP_NAMES.compile,
    ["a [NullAway] finding in a @NullMarked package (never baselined; ADR 0014)"],
  ],
  [JAVA_STEP_NAMES.architecture, ["a class already inside the layers breaks a layer rule"]],
  [
    JAVA_STEP_NAMES.nullMarked,
    ["a package already inside the layers is missing a @NullMarked package-info.java"],
  ],
  [JAVA_STEP_NAMES.tests, ["the project's own test suite failed"]],
]);

function recordBaselinesOrRefuse(
  ports: Ports,
  root: string,
  settings: JavaSettings,
): JavaBaselineCounts {
  try {
    return recordJavaBaselines(ports, root, settings);
  } catch (error) {
    if (error instanceof JavaToolFailure) {
      throw new Refusal(
        `the files were written, but the baselines could not be recorded: ${error.message}`,
      );
    }
    throw error;
  }
}

function summary(
  plan: Plan,
  counts: JavaBaselineCounts,
  docs: readonly WrittenFile[],
  existedBefore: ReadonlySet<string>,
  checkResults: readonly StepResult[],
  location: ProjectLocation,
): string {
  const lines = [
    "Númenor adopted (Java).",
    ...writtenFileLists(
      [...plan.files.keys(), ...counts.filesWritten, ...docs.map((doc) => doc.path)],
      existedBefore,
    ),
    "",
    `Architecture: ${String(plan.legacyModules.length)} legacy modules in numenor.json.`,
    `Baselines: ${String(counts.lint)} lint violations, ${String(counts.format)} unformatted files.`,
    "",
    ...adoptionCheckSection(checkResults, USUAL_CAUSES, location),
  ];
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
  lines.push("", "Next: review the changes and commit them.", "");
  return lines.join("\n");
}

function runJavaInit(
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

  const uncommitted = uncommittedChangesProblem(ports, root);
  if (uncommitted !== undefined) throw new Refusal(uncommitted);

  if (ports.fs.exists(join(root, "numenor.json"))) {
    throw new Refusal("numenor.json exists: this project has already adopted the kit");
  }

  const pomPath = join(root, "pom.xml");
  if (!ports.fs.exists(pomPath)) {
    throw new Refusal("there is no pom.xml in this folder; run `init` in the project folder");
  }

  const kit = javaKit(ports);
  const pomXml = ports.fs.readText(pomPath);
  if (hasModulesElement(pomXml)) {
    throw new Refusal(
      "pom.xml declares <modules>: v1 supports only single-module Maven projects (ADR 0012)",
    );
  }

  const classpathProcessor = findClasspathOnlyProcessor(pomXml);
  if (classpathProcessor !== undefined) {
    throw new Refusal(
      `pom.xml declares ${classpathProcessor} in <dependencies> without <annotationProcessorPaths>; configure <annotationProcessorPaths> on maven-compiler-plugin first (ADR 0012)`,
    );
  }

  const editedPom = insertMarkedProfile(pomXml, renderPomProfile(kit));

  const errorProneVersion = kit.versions["com.google.errorprone:error_prone_core"] ?? "2.53.0";
  const mvn = checkMavenAndJdk(ports, root, errorProneVersion);
  checkDependencies(ports, root, mvn);

  const legacyModules = findJavaLegacyFiles(ports.fs, root, options.package);
  const settings: JavaSettings = {
    version: 1,
    language: "java",
    pattern: "hexagonal",
    package: options.package,
    buildTool: "maven",
    baseBranch: options.baseBranch,
    legacyModules,
  };

  const plan: Plan = { files: new Map(), leftAlone: [], notes: [], legacyModules };
  plan.files.set("pom.xml", editedPom);
  planPackageJson(ports, root, plan);
  const generated = generateJavaNumenorDir(kitVersion, kit, settings);
  for (const [path, text] of Object.entries(generated)) plan.files.set(path, text);
  plan.files.set("numenor.json", serializeSettings(settings));
  for (const [path, text] of layerFiles(ports, root, options.package)) {
    plan.files.set(path, text);
  }

  const existedBefore = existingPaths(ports, root, plan.files.keys());
  for (const [path, text] of plan.files) ports.fs.writeText(join(root, path), text);
  const counts = recordBaselinesOrRefuse(ports, root, settings);
  const docs = javaAdoptionDocs(
    ports,
    location,
    options.package,
    plan.legacyModules.length,
    counts,
  );
  for (const path of existingPaths(
    ports,
    root,
    docs.map((doc) => doc.path),
  )) {
    existedBefore.add(path);
  }
  for (const doc of docs) ports.fs.writeText(join(root, doc.path), doc.text);
  const writtenSettings = readProjectSettings(ports, root);
  if (typeof writtenSettings === "string") {
    throw new Refusal(`the files were written, but ${writtenSettings}`);
  }
  const { results } = runCheckSteps(location, kitVersion, writtenSettings, undo.unwrapped);
  const warnings = writeWarnings(ports, root, undo.written());
  return {
    exitCode: 0,
    stdout: `\n${withWarnings(summary(plan, counts, docs, existedBefore, results, location), warnings)}`,
    stderr: "",
  };
}

export function initJava(
  args: readonly string[],
  cwd: string,
  kitVersion: string,
  ports: Ports,
): InitResult {
  const location = initFolder(ports, cwd);
  const undo = location === undefined ? undefined : recordWrites(ports, location);
  try {
    if (undo === undefined) throw new Refusal("not inside a git repository");
    return runJavaInit(args, cwd, kitVersion, undo.ports, undo);
  } catch (error) {
    if (error instanceof Refusal) return refusedResult(error.message, undo);
    throw error;
  }
}
