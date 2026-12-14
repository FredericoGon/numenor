import type { Kit, Ports } from "../../ports.ts";

/** The kit's Python presets, as shipped in `kit/python/`. */
export interface PythonKit extends Kit {
  readonly ruffToml: string;
  readonly basedpyrightToml: string;
}

export function pythonKit(ports: Ports): PythonKit {
  const kit = ports.kit("python");
  if (!("ruffToml" in kit)) throw new Error("the kit for python has no Ruff preset");
  return kit as PythonKit;
}
