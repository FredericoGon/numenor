import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CONTEXT_BUDGET_TOKENS,
  GUIDANCE_SECTION,
  KIT_PAIRS,
  contextCost,
  pagesFor,
} from "../src/core/budget.ts";

const kit = new URL("../kit/", import.meta.url).pathname;

function read(path: string): string {
  return readFileSync(`${kit}${path}`, "utf8");
}

function receivedBy(pair: (typeof KIT_PAIRS)[number], padding = ""): string[] {
  return [...pagesFor(pair), GUIDANCE_SECTION].map(read).concat(padding);
}

describe("context budget", () => {
  it.each(KIT_PAIRS)("keeps $language/$pattern within the budget", (pair) => {
    expect(contextCost(receivedBy(pair))).toBeLessThanOrEqual(CONTEXT_BUDGET_TOKENS);
  });

  it.each(KIT_PAIRS)("fails when a $language/$pattern page is padded past the budget", (pair) => {
    const padding = "x".repeat(CONTEXT_BUDGET_TOKENS * 4);
    expect(contextCost(receivedBy(pair, padding))).toBeGreaterThan(CONTEXT_BUDGET_TOKENS);
  });
});

describe("kit pages", () => {
  const files = [
    "pages/principles.md",
    "pages/python.md",
    "pages/typescript.md",
    "pages/java.md",
    "pages/architecture/hexagonal.md",
    "guidance-section.md",
    "standards-link-block.md",
    "typescript/standards-link-block.md",
    "java/standards-link-block.md",
    "java/README.md",
  ];

  it.each(files)("%s names no real project", (file) => {
    const withoutKitLinks = read(file).replaceAll("https://github.com/FredericoGon/numenor/", "");
    expect(withoutKitLinks).not.toMatch(/isengard|palant[ií]r|fred/i);
  });

  it("cites docs/research where a choice needs a reason", () => {
    for (const file of files.slice(0, 5)) expect(read(file)).toContain("docs/research/");
  });

  it("links the principles page to the skills it relies on", () => {
    const text = read("pages/principles.md");
    expect(text).toContain("codebase-design");
    expect(text).toContain("domain-modeling");
  });

  it("keeps ArchUnit and comment-style rules off the Java page and names ArchUnit in hexagonal", () => {
    const java = read("pages/java.md");
    expect(java).not.toMatch(/archunit/i);
    expect(java).not.toMatch(/comments say why/i);
    expect(java).not.toContain("`//`");

    const hexagonal = read("pages/architecture/hexagonal.md");
    expect(hexagonal).toContain("ArchUnit");
    expect(hexagonal).toContain("Java");
  });
});
