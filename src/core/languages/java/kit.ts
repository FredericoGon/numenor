import type { Kit, Ports } from "../../ports.ts";

/** The kit's Java presets, as shipped in `kit/java/`. */
export interface JavaKit extends Kit {
  readonly checkstyleXml: string;
  readonly errorProneArgs: string;
  readonly pomProfileXml: string;
}

export function javaKit(ports: Ports): JavaKit {
  const kit = ports.kit("java");
  if (!("checkstyleXml" in kit)) throw new Error("the kit for java has no Checkstyle preset");
  return kit as JavaKit;
}
