import { join } from "node:path";
import type { FileSystem } from "./ports.ts";
import type { Settings } from "./settings.ts";

export interface PackageLayout {
  readonly package: string;
  readonly packageRoot: "." | "src";
}

export interface ModulePlacement {
  /** Modules outside `<package>/{core,adapters,entrypoints}` that are not in `legacyModules`. */
  readonly unlisted: readonly string[];
  /** Entries in `legacyModules` that no longer exist on disk. */
  readonly stale: readonly string[];
}

const TS_LAYERS = ["core", "adapters", "entrypoints"];
const SOURCE_FILE = /\.(ts|tsx|mts|cts)$/;
const DECLARATION_FILE = /\.d\.(ts|mts|cts)$/;
const SKIPPED_DIRS = new Set(["node_modules", "dist"]);

/** Source files under `src/` that sit outside the three layers, sorted. */
export function findTypescriptLegacyFiles(fs: FileSystem, root: string): string[] {
  const found: string[] = [];
  function walk(rel: string): void {
    for (const entry of fs.readDirectory(join(root, rel))) {
      const path = `${rel}/${entry}`;
      if (fs.isDirectory(join(root, path))) {
        const layer = rel === "src" && TS_LAYERS.includes(entry);
        if (!layer && !SKIPPED_DIRS.has(entry) && !entry.startsWith(".")) walk(path);
      } else if (SOURCE_FILE.test(entry) && !DECLARATION_FILE.test(entry)) {
        found.push(path);
      }
    }
  }
  walk("src");
  return found.sort();
}

/** Like `checkModulePlacement`, for a TypeScript project: file paths under `src/`. */
export function checkTypescriptPlacement(
  fs: FileSystem,
  root: string,
  legacyModules: readonly string[],
): ModulePlacement {
  const present = findTypescriptLegacyFiles(fs, root);
  const presentSet = new Set(present);
  const recordedSet = new Set(legacyModules);
  return {
    unlisted: present.filter((file) => !recordedSet.has(file)),
    stale: legacyModules.filter((file) => !presentSet.has(file)),
  };
}

export interface BrokenImport {
  readonly importer: string;
  readonly imported: string;
  readonly chains: readonly string[];
}

export interface BrokenContract {
  readonly name: string;
  readonly violations: readonly BrokenImport[];
}

export interface ImportLinterReport {
  readonly keptContracts: readonly string[];
  readonly brokenContracts: readonly BrokenContract[];
  /** Error message when import-linter could not evaluate the contracts. */
  readonly error?: string;
}

const ROOT_EXCLUDED_DIRS = new Set(["tests", "node_modules"]);
const LAYER_DIRS = new Set(["core", "adapters", "entrypoints"]);

function toModuleName(fileRel: string, packageRoot: "." | "src"): string | undefined {
  const importRel =
    packageRoot === "src" && fileRel.startsWith("src/") ? fileRel.slice("src/".length) : fileRel;
  if (importRel === "__init__.py") return undefined;
  if (importRel.endsWith("/__init__.py")) {
    return importRel.slice(0, -"/__init__.py".length).replaceAll("/", ".");
  }
  return importRel.slice(0, -".py".length).replaceAll("/", ".");
}

/**
 * Every Python module or package outside `<package>/{core,adapters,entrypoints}`, sorted by
 * dotted name. Excludes `tests/`, hidden folders (`.venv/`, `.numenor/`, etc.), `node_modules/`,
 * `<package>/__init__.py` and `<package>/__main__.py`.
 */
export function findLegacyModules(fs: FileSystem, root: string, layout: PackageLayout): string[] {
  const pkgRelDir = layout.packageRoot === "src" ? `src/${layout.package}` : layout.package;
  const found = new Set<string>();

  function walk(relDir: string): void {
    const absDir = relDir === "" ? root : join(root, relDir);
    for (const entry of fs.readDirectory(absDir)) {
      if (entry.startsWith(".") || entry === "__pycache__" || entry.endsWith(".egg-info")) {
        continue;
      }
      const childRel = relDir === "" ? entry : `${relDir}/${entry}`;
      if (fs.isDirectory(join(root, childRel))) {
        if (relDir === "" && ROOT_EXCLUDED_DIRS.has(entry)) continue;
        if (relDir === pkgRelDir && LAYER_DIRS.has(entry)) continue;
        walk(childRel);
        continue;
      }
      if (!entry.endsWith(".py")) continue;
      if (childRel === `${pkgRelDir}/__init__.py` || childRel === `${pkgRelDir}/__main__.py`) {
        continue;
      }
      const mod = toModuleName(childRel, layout.packageRoot);
      if (mod !== undefined) found.add(mod);
    }
  }

  walk("");
  return [...found].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function checkModulePlacement(
  fs: FileSystem,
  root: string,
  settings: Pick<Settings, "package" | "packageRoot" | "legacyModules">,
): ModulePlacement {
  const present = findLegacyModules(fs, root, settings);
  const presentSet = new Set(present);
  const recordedSet = new Set(settings.legacyModules);
  return {
    unlisted: present.filter((mod) => !recordedSet.has(mod)),
    stale: settings.legacyModules.filter((mod) => !presentSet.has(mod)),
  };
}

const SUMMARY_TOTAL = /^Contracts:\s+\d+\s+kept,\s+\d+\s+broken\.$/;
const CONTRACT_STATUS = /^(.+?)\s+(KEPT|BROKEN)$/;
const VIOLATION_HEADER = /^(\S+)\s+is not allowed to import\s+(\S+):$/;
const CHAIN_START = /^-\s+(.+)$/;
const CHAIN_HOP = /^\s{2,}(\S+\s*->\s*.+)$/;
const UNDERLINE = /^-+$/;
const HAS_ALPHANUMERIC = /[A-Za-z0-9]/;

/** Parses stdout from `lint-imports` into kept contracts, broken contracts and startup errors. */
export function parseImportLinterOutput(stdout: string): ImportLinterReport {
  const rawLines = stdout.replaceAll("\r\n", "\n").split("\n");
  const totalIdx = rawLines.findIndex((line) => SUMMARY_TOTAL.test(line.trim()));

  if (totalIdx < 0) {
    const message = rawLines
      .map((line) => line.trim())
      .filter((line) => HAS_ALPHANUMERIC.test(line))
      .join(" ");
    return message === ""
      ? { keptContracts: [], brokenContracts: [] }
      : { keptContracts: [], brokenContracts: [], error: message };
  }

  const keptContracts: string[] = [];
  const brokenNames: string[] = [];
  for (const raw of rawLines.slice(0, totalIdx)) {
    const match = CONTRACT_STATUS.exec(raw.trim());
    if (match === null) continue;
    const name = match[1] ?? "";
    if (match[2] === "KEPT") keptContracts.push(name);
    else brokenNames.push(name);
  }

  const brokenSet = new Set(brokenNames);
  const byContract = new Map<string, BrokenImport[]>();
  for (const name of brokenNames) byContract.set(name, []);

  let currentContract: string | undefined;
  let currentViolation: { importer: string; imported: string; chains: string[] } | undefined;

  const afterTotal = rawLines.slice(totalIdx + 1);
  for (let i = 0; i < afterTotal.length; i++) {
    const line = afterTotal[i] ?? "";
    const trimmed = line.trim();
    if (trimmed === "" || UNDERLINE.test(trimmed) || trimmed === "Broken contracts") continue;

    const nextTrimmed = (afterTotal[i + 1] ?? "").trim();
    if (brokenSet.has(trimmed) && UNDERLINE.test(nextTrimmed)) {
      currentContract = trimmed;
      currentViolation = undefined;
      i++;
      continue;
    }

    const header = VIOLATION_HEADER.exec(trimmed);
    if (header !== null && currentContract !== undefined) {
      currentViolation = {
        importer: header[1] ?? "",
        imported: header[2] ?? "",
        chains: [],
      };
      byContract.get(currentContract)?.push(currentViolation);
      continue;
    }

    const chainStart = CHAIN_START.exec(trimmed);
    if (chainStart !== null && currentViolation !== undefined) {
      currentViolation.chains.push((chainStart[1] ?? "").trim());
      continue;
    }

    const chainHop = CHAIN_HOP.exec(line);
    if (chainHop !== null && currentViolation !== undefined && currentViolation.chains.length > 0) {
      const last = currentViolation.chains.length - 1;
      currentViolation.chains[last] =
        `${currentViolation.chains[last] ?? ""} -> ${(chainHop[1] ?? "").trim()}`;
    }
  }

  const brokenContracts: BrokenContract[] = brokenNames.map((name) => ({
    name,
    violations: byContract.get(name) ?? [],
  }));

  return { keptContracts, brokenContracts };
}
