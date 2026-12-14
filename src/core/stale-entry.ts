export type BaselineKind = "lint" | "format" | "types" | "architecture";

export interface StaleEntry {
  readonly kind: BaselineKind;
  readonly file: string;
  /** A rule code; absent for the format baseline. */
  readonly rule?: string;
}

export function describeStale(entry: StaleEntry): string {
  if (entry.kind === "lint")
    return `lint baseline: ${entry.file} ${entry.rule ?? ""} (no violation)`;
  if (entry.kind === "format") return `format baseline: ${entry.file} (already formatted)`;
  if (entry.kind === "architecture")
    return `architecture baseline: ${entry.file} (module no longer exists)`;
  return `type baseline: ${entry.file} ${entry.rule ?? ""} (no matching error)`;
}
