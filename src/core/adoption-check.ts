import type { StepResult } from "./check.ts";

/** The usual causes of a step failing right after adoption, by step name. */
export type UsualCauses = ReadonlyMap<string, readonly string[]>;

/** What `init` says about the check it ran, with the causes of only the steps that failed. */
export function adoptionCheckSection(
  results: readonly StepResult[],
  usualCauses: UsualCauses,
): string[] {
  const failed = results.filter((result) => !result.ok);
  if (failed.length === 0) {
    return [`The check passed: all ${String(results.length)} steps of \`numenor check\` pass.`];
  }
  const causes = failed.flatMap((result) =>
    result.cause === undefined ? (usualCauses.get(result.name) ?? []) : [result.cause],
  );
  return [
    "WARNING: the check fails right after adoption. Failing steps:",
    ...failed.map((result) => `  ${result.name} (${result.detail})`),
    ...(causes.length === 0 ? [] : ["Likely causes:", ...causes.map((cause) => `  - ${cause}`)]),
    "Fix them before you open the adoption's pull request; run `npm run check` to see the details.",
  ];
}
