import type { InitResult } from "./init-support.ts";
import type { Ports } from "./ports.ts";

/**
 * Hands `init` to the language whose flag the arguments carry. With no language flag, the first
 * registered language reports the missing flags, and with two the arguments conflict.
 */
export function init(
  args: readonly string[],
  cwd: string,
  kitVersion: string,
  ports: Ports,
): InitResult {
  const languages = Object.values(ports.languages);
  const asked = languages.filter((language) => args.includes(language.initFlag));
  const chosen = asked[0] ?? languages[0];
  if (asked.length > 1) {
    const flags = asked.map((language) => language.initFlag).join(" and ");
    return { exitCode: 1, stdout: "", stderr: `numenor init: ${flags} cannot be used together\n` };
  }
  if (chosen === undefined) {
    return { exitCode: 1, stdout: "", stderr: "numenor init: no language is registered\n" };
  }
  return chosen.init(args, cwd, kitVersion, ports);
}
