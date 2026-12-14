import { describe, expect, it } from "vitest";
import { isFileEntry } from "../src/core/languages/python/ruff-config.ts";

describe("isFileEntry", () => {
  it("accepts every kind of file ruff format checks", () => {
    for (const file of ["app.py", "app.pyi", "notes/explore.ipynb", "pubmed/README.md"]) {
      expect(isFileEntry(file)).toBe(true);
    }
  });

  it("rejects folders, patterns and other files", () => {
    for (const entry of [
      "legacy",
      "legacy/",
      "legacy/*.py",
      "**/*.md",
      "data.json",
      "app.py[cod]",
    ]) {
      expect(isFileEntry(entry)).toBe(false);
    }
  });
});
