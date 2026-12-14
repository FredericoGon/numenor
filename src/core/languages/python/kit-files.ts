import { readme } from "../../kit-readme.ts";
import type { PythonKit } from "./kit.ts";
import type { PythonSettings } from "./settings.ts";

const IO_MODULES = ["subprocess", "socket", "http", "urllib", "requests", "httpx", "aiohttp"];

function tomlList(items: readonly string[]): string {
  return `[${items.map((item) => JSON.stringify(item)).join(", ")}]`;
}

/**
 * Import-linter treats modules outside `root_package` as external packages and rejects dotted
 * submodules on them; forbidding their top-level name forbids every submodule too. Within
 * `root_package`, direct children (`<package>.<child>`) cover both legacy modules and regular
 * legacy subpackages while skipping files in folders without `__init__.py` that Grimp ignores.
 */
function forbiddenCoreModules(settings: PythonSettings): string[] {
  const prefix = `${settings.package}.`;
  const modules: string[] = [];
  for (const mod of settings.legacyModules) {
    if (!mod.startsWith(prefix) && mod !== settings.package) {
      const top = mod.split(".")[0];
      if (top !== undefined && top !== "") modules.push(top);
    } else if (mod.split(".").length === 2) {
      modules.push(mod);
    }
  }
  return [...new Set([...modules, ...IO_MODULES])];
}

function importLinterConfig(settings: PythonSettings): string {
  const name = settings.package;
  return [
    "[tool.importlinter]",
    `root_package = ${JSON.stringify(name)}`,
    "include_external_packages = true",
    "",
    "[[tool.importlinter.contracts]]",
    'name = "Layers: entrypoints, then adapters, then core"',
    'type = "layers"',
    `layers = ${tomlList([`${name}.entrypoints`, `${name}.adapters`, `${name}.core`])}`,
    "",
    "[[tool.importlinter.contracts]]",
    'name = "Core imports no legacy module and no I/O library"',
    'type = "forbidden"',
    `source_modules = ${tomlList([`${name}.core`])}`,
    `forbidden_modules = ${tomlList(forbiddenCoreModules(settings))}`,
    "",
    "[[tool.importlinter.contracts]]",
    'name = "Adapters do not import entrypoints"',
    'type = "forbidden"',
    `source_modules = ${tomlList([`${name}.adapters`])}`,
    `forbidden_modules = ${tomlList([`${name}.entrypoints`])}`,
    "",
  ].join("\n");
}

/**
 * The kit-owned `.numenor/` folder, as relative path to content. A pure function of the
 * kit version, the kit's presets and the project's settings, so it can be regenerated.
 */
export function generateNumenorDir(
  kitVersion: string,
  kit: PythonKit,
  settings: PythonSettings,
): Readonly<Record<string, string>> {
  const pages = Object.fromEntries(
    Object.entries(kit.pages).map(([page, text]) => [`.numenor/pages/${page}`, text] as const),
  );
  return {
    ...pages,
    ".numenor/README.md": readme(kitVersion, "Ruff and basedpyright"),
    ".numenor/ruff.toml": kit.ruffToml,
    ".numenor/basedpyright.toml": kit.basedpyrightToml,
    ".numenor/versions.json": `${JSON.stringify(kit.versions, null, 2)}\n`,
    ".numenor/importlinter.toml": importLinterConfig(settings),
  };
}

/** The exact pins of the kit-owned `numenor` dependency group. */
export function dependencyPins(kit: PythonKit): string[] {
  return Object.entries(kit.versions).map(([tool, version]) => `${tool}==${version}`);
}

/** The lines of the kit-owned `numenor` dependency group. */
export function dependencyGroupLine(kit: PythonKit): string {
  const pins = dependencyPins(kit).map((pin) => `  ${JSON.stringify(pin)},`);
  return ["numenor = [", ...pins, "]"].join("\n");
}
