import { serializeSettings } from "../../settings.ts";
import type { Language } from "../language.ts";
import {
  checkNullMarkedPackages,
  cleanupCompiledArchitectureTest,
  javaFailureNote,
  javaSteps,
  judgeJavaStep,
  pomIntegrityProblems,
} from "./check.ts";
import { initJava } from "./init.ts";
import { generateJavaNumenorDir } from "./kit-files.ts";
import { javaKit } from "./kit.ts";
import { checkJavaPlacement } from "./placement.ts";
import { javaPackagePath, parseJavaSettings, type JavaSettings } from "./settings.ts";

const UPGRADE_FILES = ["numenor.json", "pom.xml"];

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
  judgeStep: judgeJavaStep,
  failureNote: javaFailureNote,
  afterSteps: (ports, root, settings) => {
    cleanupCompiledArchitectureTest(ports.fs, root, settings);
  },
  extraChecks: checkNullMarkedPackages,

  staleEntries: () => ({ stale: [] }),
  shrinkBaselines: () => ({ stale: [], error: "baselines for Java are not available yet" }),
  debt(_ports, _root, settings, sink) {
    for (const file of settings.legacyModules) sink.architecture(file);
  },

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
