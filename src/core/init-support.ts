export interface InitResult {
  readonly exitCode: 0 | 1;
  readonly stdout: string;
  readonly stderr: string;
}

/** A reason `init` stops before changing anything; its message is printed to the user. */
export class Refusal extends Error {}

export function indentOf(text: string): string {
  return /^([ \t]+)"/m.exec(text)?.[1] ?? "  ";
}

export function jsonObject(text: string, file: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // reported below with the file name
  }
  throw new Refusal(`${file} is not a plain JSON object, so it cannot be edited safely`);
}
