# 02: `init` replaces an existing "Coding standards" section

**What to build:** Spec item 2 and story 3 (#13). When `CLAUDE.md` or `AGENTS.md` already has a `## Coding standards` section (any heading level 2 with that text, case-insensitive), `init` replaces that section, up to the next heading of the same or a higher level, with the kit's section, instead of appending a second one. Its summary says which file's section it replaced and suggests moving anything project-specific into `docs/coding-standards.md`. A file without such a section behaves as today.

**Blocked by:** None

**Status:** done

- [x] A guidance file with an existing section ends with exactly one "Coding standards" section, the kit's, and the text around it is unchanged
- [x] The summary names the replaced section
- [x] A guidance file without the section gets the kit's section as before
- [x] Tested through the core with fakes and end to end through the CLI

## Comments

- Tests drive `main` (the CLI's entry function) against throwaway git repos with a fake `uv` runner, as the other init tests do; there is no separate in-memory-fake init test.
- Headings inside fenced code blocks are ignored. A level-2 heading with trailing `#`s still matches. A section ends at the next heading of level 1 or 2.
- Human review: the reviewer step failed to start (a sandbox mount error), so the review was done by hand. Merged main (tickets 01, 03, 04) in cleanly; on a real adopted throwaway project with an existing section between other headings, `init` left one "Coding standards" section, kept the surrounding text, named the replacement in the summary, and reported that the check passed.
