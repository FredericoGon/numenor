import type { Kit, Ports } from "../../ports.ts";

/** The kit's TypeScript presets, as shipped in `kit/typescript/`. */
export interface TypescriptKit extends Kit {
  readonly eslintConfig: string;
  readonly tsconfig: string;
  readonly prettierConfig: string;
}

export function typescriptKit(ports: Ports): TypescriptKit {
  const kit = ports.kit("typescript");
  if (!("eslintConfig" in kit)) throw new Error("the kit for typescript has no ESLint preset");
  return kit as TypescriptKit;
}
