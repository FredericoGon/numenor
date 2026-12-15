import { serializeSettings } from "../../settings.ts";
import type { Language } from "../language.ts";
import {
  findStaleJava,
  JAVA_FORMAT_BASELINE,
  JAVA_LINT_BASELINE,
  shrinkJavaBaselines,
} from "./baselines.ts";
import {
  checkNullMarkedPackages,
  cleanupCompiledArchitectureTest,
  javaFailureNote,
  javaSteps,
  judgeJavaStep,
  pomIntegrityProblems,
  runJavaStep,
} from "./check.ts";
import { javaDebt } from "./debt.ts";
import { initJava } from "./init.ts";
import { generateJavaNumenorDir } from "./kit-files.ts";
import { javaKit } from "./kit.ts";
import { checkJavaPlacement } from "./placement.ts";
import { javaPackagePath, parseJavaSettings, type JavaSettings } from "./settings.ts";

const UPGRADE_FILES = ["numenor.json", "pom.xml", JAVA_FORMAT_BASELINE, JAVA_LINT_BASELINE];

export const javaLanguage: Language<JavaSettings> = {
  id: "java",
  initFlag: "--java",

  parseSettings: parseJavaSettings,
  serializeSettings,
  kitFiles: (ports, kitVersion, settings) =>
    generateJavaNumenorDir(kitVersion, javaKit(ports), settings),
  extraIntegrityProblems: (ports, root) => pomIntegrityProblems(ports, root),

  steps: javaSteps,
  skipStep: () => undefined,
  runStep: runJavaStep,
  judgeStep: judgeJavaStep,
  failureNote: javaFailureNote,
  afterSteps: (ports, root, settings) => {
    cleanupCompiledArchitectureTest(ports.fs, root, settings);
  },
  extraChecks: checkNullMarkedPackages,

  staleEntries: (ports, root, _settings, runs) => findStaleJava(ports, root, runs),
  shrinkBaselines: shrinkJavaBaselines,
  debt: javaDebt,

  placement: (ports, root, settings) => checkJavaPlacement(ports.fs, root, settings),
  describePlacement: (settings) => ({
    noun: "files",
    layersDir: `src/main/java/${javaPackagePath(settings.package)}`,
  }),

  upgradeFiles: () => UPGRADE_FILES,
  looseningFindings: () => ({
    status: "error",
    message: "the loosening guard for Java is not available yet",
    summary: "not available yet",
  }),

  init: initJava,
  upgrade: () => ({
    exitCode: 1,
    stdout: "",
    stderr: "numenor upgrade: upgrade for Java is not available yet\n",
  }),
};
