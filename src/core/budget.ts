export const CONTEXT_BUDGET_TOKENS = 3000;

export interface KitPair {
  readonly language: string;
  readonly pattern: string;
}

export const KIT_PAIRS: readonly KitPair[] = [
  { language: "python", pattern: "hexagonal" },
  { language: "typescript", pattern: "hexagonal" },
  { language: "java", pattern: "hexagonal" },
];

export const GUIDANCE_SECTION = "guidance-section.md";

/** Kit-relative paths of the pages a project of this language and pattern receives. */
export function pagesFor(pair: KitPair): readonly string[] {
  return [
    "pages/principles.md",
    `pages/${pair.language}.md`,
    `pages/architecture/${pair.pattern}.md`,
  ];
}

/** Rough token count: one token per four characters, the measure ADR 0006 sets. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function contextCost(texts: readonly string[]): number {
  return estimateTokens(texts.join(""));
}
