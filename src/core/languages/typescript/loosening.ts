import { isRecord } from "../../toml-parse.ts";
import type { LooseningFindings, ReadFile } from "../language.ts";
import type { Ports } from "../../ports.ts";
import { addedSuppressions, type SuppressionRules } from "../../suppressions.ts";
import { join } from "node:path";

/** Reads a project file at one revision; undefined when it does not exist there. */

const BLOCK_START = "# >>> numenor baseline";
const BLOCK_END = "# <<< numenor baseline";
const KIT_ESLINT = ".numenor/eslint.config.js";
/** Generated from numenor.json, whose growth is checked on its own. */
const DERIVED_KIT_FILE = ".numenor/dependency-cruiser.cjs";

function stripJsonc(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const char = text[i] ?? "";
    const pair = text.slice(i, i + 2);
    if (char === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (pair === "//") {
      const end = text.indexOf("\n", i);
      i = end < 0 ? text.length : end;
    } else if (pair === "/*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 2;
    } else {
      out += char;
      i++;
    }
  }
  return out.replaceAll(/,(\s*[}\]])/g, "$1");
}

function parseJsonc(text: string | undefined): Record<string, unknown> {
  if (text === undefined) return {};
  try {
    const parsed: unknown = JSON.parse(stripJsonc(text));
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function parseJson(text: string | undefined): Record<string, unknown> {
  if (text === undefined) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function countsPerFile(value: unknown, pick: (item: unknown) => unknown): Map<string, number> {
  const result = new Map<string, number>();
  if (!isRecord(value)) return result;
  for (const [file, items] of Object.entries(value)) {
    if (!isRecord(items)) continue;
    for (const [key, item] of Object.entries(items)) {
      const count = pick(item);
      if (typeof count === "number") result.set(`${file}\0${key}`, count);
    }
  }
  return result;
}

function grownCounts(
  label: string,
  base: ReadonlyMap<string, number>,
  current: ReadonlyMap<string, number>,
): string[] {
  const added: string[] = [];
  for (const [encoded, count] of current) {
    const [file = "", key = ""] = encoded.split("\0");
    for (let index = (base.get(encoded) ?? 0) + 1; index <= count; index++) {
      const suffix = index === 1 ? "" : ` (#${String(index)})`;
      added.push(`${label}: added ${file} ${key}${suffix}`);
    }
  }
  return added;
}

function prettierList(text: string | undefined): Set<string> {
  const lines = (text ?? "").split("\n").map((line) => line.replace(/\r$/, ""));
  const start = lines.findIndex((line) => line.startsWith(BLOCK_START));
  const end = lines.findIndex((line, i) => i > start && line.startsWith(BLOCK_END));
  if (start < 0 || end < 0) return new Set();
  return new Set(lines.slice(start + 1, end).filter((line) => line.trim() !== ""));
}

function baselineGrowth(base: ReadFile, current: ReadFile): string[] {
  const out: string[] = [];
  const lint = (read: ReadFile) =>
    countsPerFile(parseJson(read("eslint-suppressions.json")), (item) =>
      isRecord(item) ? item.count : undefined,
    );
  out.push(...grownCounts("lint baseline", lint(base), lint(current)));
  const basePrettier = prettierList(base(".prettierignore"));
  for (const file of prettierList(current(".prettierignore"))) {
    if (!basePrettier.has(file)) out.push(`format baseline: added ${file}`);
  }
  const types = (read: ReadFile) =>
    countsPerFile(parseJson(read(".numenor-baseline/types.json")).files, (item) => item);
  out.push(...grownCounts("type baseline", types(base), types(current)));
  const legacy = (read: ReadFile) =>
    new Set(strings(parseJson(read("numenor.json")).legacyModules));
  const baseLegacy = legacy(base);
  for (const mod of legacy(current)) {
    if (!baseLegacy.has(mod)) out.push(`architecture baseline: added ${mod}`);
  }
  return out;
}

function kitDependencies(base: ReadFile, current: ReadFile): string[] {
  const names = new Set([
    ...Object.keys(parseJson(base(".numenor/versions.json"))),
    ...Object.keys(parseJson(current(".numenor/versions.json"))),
  ]);
  const deps = (read: ReadFile) => {
    const field = parseJson(read("package.json")).devDependencies;
    return isRecord(field) ? field : {};
  };
  const [before, after] = [deps(base), deps(current)];
  const out: string[] = [];
  for (const name of [...names].sort()) {
    const [was, now] = [before[name], after[name]];
    if (was === now) continue;
    out.push(
      typeof now === "string"
        ? `package.json: changed kit devDependency ${name} from ${JSON.stringify(was)} to ${JSON.stringify(now)}`
        : `package.json: removed kit devDependency ${name}`,
    );
  }
  return out;
}

// ---- ESLint config of the project -------------------------------------------------------------

function matchingClose(text: string, open: number): number {
  let depth = 0;
  let quote = "";
  for (let i = open; i < text.length; i++) {
    const char = text[i] ?? "";
    if (quote !== "") {
      if (char === "\\") i++;
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === "{" || char === "[" || char === "(") depth++;
    else if (char === "}" || char === "]" || char === ")") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return text.length;
}

const SEVERITY: Record<string, number> = { off: 0, "0": 0, warn: 1, "1": 1, error: 2, "2": 2 };

/** Rule name → severity, from every `rules: { ... }` block in the config's text. */
function eslintRules(text: string): Map<string, number> {
  const rules = new Map<string, number>();
  for (const block of text.matchAll(/\brules\s*:\s*\{/g)) {
    const open = block.index + block[0].length - 1;
    const body = text.slice(open + 1, matchingClose(text, open));
    const entry =
      /(?:^|[,{\s])(?:"([^"]+)"|'([^']+)'|([A-Za-z_$][\w$-]*))\s*:\s*\[?\s*(?:"(\w+)"|'(\w+)'|(\d))/g;
    let depth = 0;
    let last = 0;
    for (const match of body.matchAll(entry)) {
      for (const char of body.slice(last, match.index)) {
        if ("{[(".includes(char)) depth++;
        if ("}])".includes(char)) depth--;
      }
      last = match.index;
      if (depth !== 0) continue;
      const name = match[1] ?? match[2] ?? match[3] ?? "";
      const level = SEVERITY[match[4] ?? match[5] ?? match[6] ?? ""];
      if (level !== undefined) rules.set(name, level);
    }
  }
  return rules;
}

const LEVEL_NAMES = ["off", "warn", "error"];

function eslintIgnores(text: string): Set<string> {
  const result = new Set<string>();
  for (const block of text.matchAll(/\bignores\s*:\s*\[/g)) {
    const open = block.index + block[0].length - 1;
    const body = text.slice(open + 1, matchingClose(text, open));
    for (const item of body.matchAll(/"([^"]*)"|'([^']*)'/g)) result.add(item[1] ?? item[2] ?? "");
  }
  return result;
}

function eslintConfigLoosenings(base: ReadFile, current: ReadFile): string[] {
  const file = "eslint.config.js";
  const [before, after] = [base(file), current(file)];
  if (before === undefined || after === undefined) return [];
  const out: string[] = [];
  if (before.includes(KIT_ESLINT) && !after.includes(KIT_ESLINT)) {
    out.push(`eslint config: dropped the kit's config (${KIT_ESLINT})`);
  }
  const baseRules = eslintRules(before);
  for (const [rule, level] of eslintRules(after)) {
    const was = baseRules.get(rule) ?? 2;
    if (level < was) {
      out.push(
        `eslint config: lowered ${rule} from ${JSON.stringify(LEVEL_NAMES[was])} to ${JSON.stringify(LEVEL_NAMES[level])}`,
      );
    }
  }
  const baseIgnores = eslintIgnores(before);
  for (const pattern of eslintIgnores(after)) {
    if (!baseIgnores.has(pattern))
      out.push(`eslint config: added ignore ${JSON.stringify(pattern)}`);
  }
  return out;
}

// ---- tsconfig.json of the project ---------------------------------------------------------------

function tsconfigLoosenings(base: ReadFile, current: ReadFile): string[] {
  const file = "tsconfig.json";
  const [beforeText, afterText] = [base(file), current(file)];
  if (beforeText === undefined || afterText === undefined) return [];
  const [before, after] = [parseJsonc(beforeText), parseJsonc(afterText)];
  const out: string[] = [];
  const excluded = new Set(strings(before.exclude));
  for (const pattern of strings(after.exclude)) {
    if (!excluded.has(pattern)) out.push(`tsconfig.json: added exclude ${JSON.stringify(pattern)}`);
  }
  return out;
}

/**
 * What got looser in a TypeScript project between two revisions, apart from suppression
 * comments. An upgrade of the kit may change kit-owned files and grow baselines.
 */
export function typescriptLoosenings(
  base: ReadFile,
  current: ReadFile,
  changedFiles: readonly string[],
  upgradeOnly: boolean,
): string[] {
  const out: string[] = [];
  if (!upgradeOnly) {
    for (const file of changedFiles) {
      if (file.startsWith(".numenor/") && file !== DERIVED_KIT_FILE) {
        out.push(`kit file: changed ${file}`);
      }
    }
    out.push(...kitDependencies(base, current), ...baselineGrowth(base, current));
  }
  out.push(...eslintConfigLoosenings(base, current), ...tsconfigLoosenings(base, current));
  return out;
}

const TYPESCRIPT_SUPPRESSION =
  /\/\/\s*eslint-disable(?:-next-line|-line)?\b[^\n]*|\/\*\s*eslint-disable(?:-next-line|-line)?\b[\s\S]*?\*\/|(?:\/\/|\/\*+)\s*@ts-(?:expect-error|ignore|nocheck)\b[^\n]*/g;

/** Suppression comments in TypeScript source: the whole comment, with its description. */
export function findTypescriptSuppressions(source: string): string[] {
  return [...source.matchAll(TYPESCRIPT_SUPPRESSION)].map((match) =>
    match[0].replaceAll(/\s+/g, " ").trim(),
  );
}

/** TypeScript's suppression comments: `eslint-disable` and `@ts-` comments. */
const TYPESCRIPT_SUPPRESSIONS: SuppressionRules = {
  isSource: (file) => /\.(?:ts|tsx|mts|cts)$/.test(file),
  find: findTypescriptSuppressions,
};

/** What the branch loosened in the project's TypeScript, ESLint and layer settings. */
export function typescriptLooseningFindings(
  ports: Ports,
  root: string,
  mergeBase: string,
  upgradeOnly: boolean,
): LooseningFindings {
  const readBase: ReadFile = (relPath) => ports.git.showFile(root, mergeBase, relPath);
  const readCurrent: ReadFile = (relPath) => {
    const abs = join(root, relPath);
    return ports.fs.exists(abs) && !ports.fs.isDirectory(abs) ? ports.fs.readText(abs) : undefined;
  };
  return {
    status: "found",
    loosenings: [
      ...typescriptLoosenings(
        readBase,
        readCurrent,
        ports.git.changedFiles(root, mergeBase),
        upgradeOnly,
      ),
      ...addedSuppressions(ports, root, mergeBase, TYPESCRIPT_SUPPRESSIONS),
    ],
  };
}
