import { join } from "node:path";
import type { Ports } from "../../ports.ts";
import { readStringArray, readStringLists, setStringArray, setTableBody } from "./toml-text.ts";

/** Where the project's own Ruff settings live, and what its tables are called there. */
export interface RuffConfig {
  /** Path relative to the project root. */
  readonly file: string;
  readonly ignoresTable: string;
  readonly formatTable: string;
}

export interface RuffBaselines {
  /** File to the rule codes recorded for it. */
  readonly lint: ReadonlyMap<string, readonly string[]>;
  /** Files excluded from formatting. */
  readonly format: readonly string[];
}

/** Files `ruff format` checks: Python sources, stubs, notebooks, and the Python code blocks in Markdown. */
const FORMATTED_FILE = /\.(pyi?|ipynb|md)$/;

export function ruffConfigFor(ports: Ports, root: string): RuffConfig {
  const standalone = [".ruff.toml", "ruff.toml"].find((file) => ports.fs.exists(join(root, file)));
  if (standalone !== undefined) {
    return {
      file: standalone,
      ignoresTable: "lint.extend-per-file-ignores",
      formatTable: "format",
    };
  }
  return {
    file: "pyproject.toml",
    ignoresTable: "tool.ruff.lint.extend-per-file-ignores",
    formatTable: "tool.ruff.format",
  };
}

/** True for an entry that names one file Ruff checks, not a folder or a pattern. */
export function isFileEntry(entry: string): boolean {
  return FORMATTED_FILE.test(entry) && !/[*?[\]]/.test(entry);
}

export function readRuffBaselines(ports: Ports, root: string, config: RuffConfig): RuffBaselines {
  const path = join(root, config.file);
  const text = ports.fs.exists(path) ? ports.fs.readText(path) : "";
  return {
    lint: readStringLists(text, config.ignoresTable),
    format: readStringArray(text, config.formatTable, "exclude").filter(isFileEntry),
  };
}

/** Replaces the recorded lint entries and the excluded files, keeping everything else. */
export function writeRuffBaselines(
  ports: Ports,
  root: string,
  config: RuffConfig,
  baselines: RuffBaselines,
): void {
  const path = join(root, config.file);
  let text = ports.fs.readText(path);
  const body = [...baselines.lint]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(
      ([file, rules]) =>
        `${JSON.stringify(file)} = [${rules.map((r) => JSON.stringify(r)).join(", ")}]`,
    );
  text = setTableBody(text, config.ignoresTable, body);
  const others = readStringArray(text, config.formatTable, "exclude").filter(
    (entry) => !isFileEntry(entry),
  );
  const exclude = [...others, ...[...baselines.format].sort()];
  text = setStringArray(text, config.formatTable, "exclude", exclude);
  ports.fs.writeText(path, text);
}

/** The name of the temporary config that `ruff` reads while the baselines are switched off. */
export const UNBASELINED_CONFIG = ".numenor-ruff-unbaselined.toml";

const HEADER = /^\s*\[(\[?)\s*([A-Za-z0-9_."' -]+?)\s*\]\]?\s*(#.*)?$/;

/** The `[tool.ruff]` tables of a pyproject.toml, written as the tables of a ruff.toml. */
function ruffTomlFromPyproject(text: string): string {
  const top: string[] = [];
  const rest: string[] = [];
  let into: string[] | undefined;
  for (const line of text.split("\n")) {
    const header = HEADER.exec(line);
    if (header !== null) {
      const name = (header[2] ?? "").replaceAll(/\s+/g, "");
      if (name === "tool.ruff") {
        into = top;
      } else if (name.startsWith("tool.ruff.")) {
        into = rest;
        const open = header[1] === "[" ? "[[" : "[";
        const close = header[1] === "[" ? "]]" : "]";
        rest.push(`${open}${name.slice("tool.ruff.".length)}${close}`);
      } else {
        into = undefined;
      }
      continue;
    }
    into?.push(line);
  }
  return `${[...top, ...rest].join("\n")}\n`;
}

/**
 * The project's Ruff settings with the recorded lint entries and excluded files removed, as the
 * text of a ruff.toml. Ruff merges an inline `--config` override into the per-file ignores
 * instead of replacing them, so a file is the only way to switch the baselines off.
 */
export function unbaselinedRuffConfig(ports: Ports, root: string, config: RuffConfig): string {
  let text = ports.fs.readText(join(root, config.file));
  text = setTableBody(text, config.ignoresTable, []);
  const others = readStringArray(text, config.formatTable, "exclude").filter(
    (entry) => !isFileEntry(entry),
  );
  text = setStringArray(text, config.formatTable, "exclude", others);
  return config.file === "pyproject.toml" ? ruffTomlFromPyproject(text) : text;
}
