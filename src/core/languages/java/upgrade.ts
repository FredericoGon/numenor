import { join } from "node:path";
import type { CliResult } from "../../cli.ts";
import { Refusal } from "../../init-support.ts";
import type { Ports } from "../../ports.ts";
import { rewriteKitFolder, upgradeFailure, upgradeReport } from "../../upgrade-support.ts";
import { addNewJavaViolations, describeDiagnostic, JavaToolFailure } from "./baselines.ts";
import { generateJavaNumenorDir } from "./kit-files.ts";
import { javaKit } from "./kit.ts";
import { renderPomProfile, replaceMarkedProfile } from "./pom-text.ts";
import type { JavaSettings } from "./settings.ts";

export function upgradeJava(
  root: string,
  kitVersion: string,
  settings: JavaSettings,
  ports: Ports,
): CliResult {
  const pomPath = join(root, "pom.xml");
  if (!ports.fs.exists(pomPath)) return upgradeFailure("pom.xml not found");

  const kit = javaKit(ports);
  const pomBefore = ports.fs.readText(pomPath);
  let pomAfter: string;
  try {
    pomAfter = replaceMarkedProfile(pomBefore, renderPomProfile(kit));
  } catch (error) {
    if (error instanceof Refusal) return upgradeFailure(error.message);
    throw error;
  }

  const changed = rewriteKitFolder(ports, root, generateJavaNumenorDir(kitVersion, kit, settings));
  if (pomAfter !== pomBefore) {
    ports.fs.writeText(pomPath, pomAfter);
    changed.push("pom.xml (numenor profile)");
  }

  try {
    const { added, nullAway } = addNewJavaViolations(ports, root, settings);
    return upgradeReport(kitVersion, changed, undefined, added, nullAway.map(describeDiagnostic));
  } catch (error) {
    if (error instanceof JavaToolFailure) {
      return upgradeFailure(
        `the kit-owned files were rewritten, but the baselines could not be updated: ${error.message}`,
      );
    }
    throw error;
  }
}
