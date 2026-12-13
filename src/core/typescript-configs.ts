import { Refusal } from "./init-support.ts";

const ESLINT_KIT = "./.numenor/eslint.config.js";
const PRETTIER_KIT = "./.numenor/prettier.config.js";
const TSCONFIG_KIT = "./.numenor/tsconfig.json";
const DEPCRUISE_KIT = "./.numenor/dependency-cruiser.cjs";

export const NEW_ESLINT_CONFIG = `import numenor from "${ESLINT_KIT}";\n\nexport default [...numenor];\n`;
export const NEW_PRETTIER_CONFIG = `export { default } from "${PRETTIER_KIT}";\n`;
export const NEW_TSCONFIG = `{\n  "extends": "${TSCONFIG_KIT}"\n}\n`;

/** Puts `item` first inside the bracket that opens at `open`, keeping the file's own layout. */
function insertFirst(text: string, open: number, item: string): string {
  const head = text.slice(0, open + 1);
  const rest = text.slice(open + 1);
  const multiline = /^[ \t]*\r?\n([ \t]*)(\S)?/.exec(rest);
  if (multiline !== null) {
    const closing = multiline[2] === "]" || multiline[2] === ")" || multiline[2] === "}";
    const indent = `${multiline[1] ?? ""}${closing ? "  " : ""}`;
    return `${head}\n${indent}${item},${rest}`;
  }
  const inline = /^([ \t]*)(\S)?/.exec(rest);
  const space = inline?.[1] ?? "";
  if (inline?.[2] === "]" || inline?.[2] === ")" || inline?.[2] === "}") {
    const padded = text[open] === "{" ? ` ${item} ` : item;
    return `${head}${padded}${rest.slice(space.length)}`;
  }
  return `${head}${space}${item}, ${rest.slice(space.length)}`;
}

/** The import line goes first, joined to the file's own imports when it starts with one. */
function withImport(importLine: string, text: string): string {
  return `${importLine}${text.startsWith("import") ? "" : "\n"}${text}`;
}

/** `defineConfig`, or `config` of the namespace imported from typescript-eslint. */
function isConfigHelper(text: string, callee: string): boolean {
  if (callee === "defineConfig") return true;
  const [namespace, member, ...more] = callee.split(".");
  if (namespace === undefined || member !== "config" || more.length > 0) return false;
  const imported = new RegExp(
    `import\\s+(\\*\\s+as\\s+)?${namespace.replaceAll("$", "\\$")}\\s+from\\s+["']typescript-eslint["']`,
  );
  return imported.test(text);
}

const DEFAULT_EXPORT = /export\s+default\s+(?:([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\(\s*)?/;

/**
 * Extends an ESLint flat config written as `export default [...]`, `export default
 * tseslint.config(...)` or `export default defineConfig(...)` so that it starts with the kit's.
 */
export function extendEslintConfig(text: string, file: string): string {
  if (text.includes(ESLINT_KIT)) return text;
  const reason = `${file} is a flat config that numenor cannot extend: its default export must be an array, or a call of \`tseslint.config(...)\` or \`defineConfig(...)\`, written in the file. Add \`...numenor\` yourself, or move its rules into a config that does`;
  const match = DEFAULT_EXPORT.exec(text);
  if (match === null) throw new Refusal(reason);
  const callee = match[1];
  const start = match.index + match[0].length;
  const importLine = `import numenor from "${ESLINT_KIT}";\n`;
  if (callee === undefined) {
    if (text[start] !== "[") throw new Refusal(reason);
    return withImport(importLine, insertFirst(text, start, "...numenor"));
  }
  if (!isConfigHelper(text, callee)) throw new Refusal(reason);
  const open = text[start] === "[" ? start : match.index + match[0].lastIndexOf("(");
  return withImport(importLine, insertFirst(text, open, "...numenor"));
}

/** Extends a Prettier config written as `export default { ... }`; undefined when it cannot. */
export function extendPrettierConfig(text: string): string | undefined {
  if (text.includes(PRETTIER_KIT)) return text;
  const match = /export\s+default\s*\{/.exec(text);
  if (match === null) return undefined;
  const open = match.index + match[0].length - 1;
  const importLine = `import numenor from "${PRETTIER_KIT}";\n`;
  return withImport(importLine, insertFirst(text, open, "...numenor"));
}

/** Extends a CommonJS dependency-cruiser config written as `module.exports = { ... }`. */
export function extendDependencyCruiserConfig(text: string, file: string): string {
  if (text.includes(DEPCRUISE_KIT)) return text;
  const match = /module\.exports\s*=\s*\{/.exec(text);
  if (match === null) {
    throw new Refusal(
      `${file} cannot be extended: it must be written as \`module.exports = { ... }\``,
    );
  }
  if (/(^|[\s,{])["']?extends["']?\s*:/m.test(text)) {
    throw new Refusal(
      `${file} already has an \`extends\`; it can extend only the kit's config (${DEPCRUISE_KIT})`,
    );
  }
  const open = match.index + match[0].length - 1;
  return insertFirst(text, open, `extends: ${JSON.stringify(DEPCRUISE_KIT)}`);
}

/** Text with comments and the insides of strings blanked, so structure can be found by offset. */
function maskJsonc(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const char = text[i] ?? "";
    const pair = text.slice(i, i + 2);
    if (pair === "//") {
      const end = text.indexOf("\n", i);
      const stop = end < 0 ? text.length : end;
      out += " ".repeat(stop - i);
      i = stop;
    } else if (pair === "/*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end < 0 ? text.length : end + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop;
    } else if (char === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += `"${"x".repeat(Math.max(0, j - i - 1))}"`;
      i = j + 1;
    } else {
      out += char;
      i++;
    }
  }
  return out.slice(0, text.length);
}

function matching(masked: string, open: number): number {
  let depth = 0;
  for (let i = open; i < masked.length; i++) {
    const char = masked[i];
    if (char === "[" || char === "{") depth++;
    if (char === "]" || char === "}") depth--;
    if (depth === 0) return i;
  }
  return -1;
}

/** The offsets of the top-level `"extends"` value (start, end exclusive), if there is one. */
function findExtends(text: string, masked: string): { start: number; end: number } | undefined {
  let depth = 0;
  for (let i = 0; i < masked.length; i++) {
    const char = masked[i];
    if (char === "{" || char === "[") depth++;
    else if (char === "}" || char === "]") depth--;
    else if (char === '"') {
      const close = masked.indexOf('"', i + 1);
      const after = /^\s*:\s*/.exec(masked.slice(close + 1));
      if (depth === 1 && after !== null && text.slice(i, close + 1) === '"extends"') {
        const start = close + 1 + after[0].length;
        const end =
          masked[start] === "[" ? matching(masked, start) + 1 : masked.indexOf('"', start + 1) + 1;
        return end > start ? { start, end } : undefined;
      }
      i = close;
    }
  }
  return undefined;
}

/** Adds the kit's tsconfig to the project's `extends`, keeping comments and layout. */
export function extendTsconfig(text: string, file: string): string {
  if (text.includes(TSCONFIG_KIT)) return text;
  const masked = maskJsonc(text);
  const kit = JSON.stringify(TSCONFIG_KIT);
  const found = findExtends(text, masked);
  if (found !== undefined) {
    const value = text.slice(found.start, found.end);
    if (value.startsWith('"')) {
      return `${text.slice(0, found.start)}[${value}, ${kit}]${text.slice(found.end)}`;
    }
    const inner = masked.slice(found.start + 1, found.end - 1);
    const last = inner.trimEnd();
    if (last === "") return `${text.slice(0, found.start + 1)}${kit}]${text.slice(found.end)}`;
    const at = found.start + 1 + last.length;
    const insertion = last.endsWith(",") ? ` ${kit},` : `, ${kit}`;
    return `${text.slice(0, at)}${insertion}${text.slice(at)}`;
  }
  const open = masked.indexOf("{");
  if (open < 0 || masked.slice(0, open).trim() !== "") {
    throw new Refusal(`${file} is not a JSON object, so it cannot be edited safely`);
  }
  const empty = masked
    .slice(open + 1)
    .trimStart()
    .startsWith("}");
  const indent = /^([ \t]+)"/m.exec(text)?.[1] ?? "  ";
  const line = `\n${indent}"extends": ${kit}${empty ? "\n" : ","}`;
  return `${text.slice(0, open + 1)}${line}${text.slice(open + 1)}`;
}
