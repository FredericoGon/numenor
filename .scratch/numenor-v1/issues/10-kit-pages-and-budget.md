# 10: The kit pages and the context budget

**What to build:** The written standards (spec, "Pages and budget"; stories 30–33; ADR 0006), written from `docs/research/` and citing it:

- `kit/pages/principles.md`: the dependency rule and the four stances (deep modules over tiny functions, with lint limits only as a backstop; comments say why, never what; test-first for behaviour changes, through public interfaces; interfaces only where the core needs the outside world, a port with one real adapter being fine because the test's fake is the second). Links to the `codebase-design` and `domain-modeling` skills rather than repeating them.
- `kit/pages/python.md`: only the Python judgement rules no tool in the presets checks.
- `kit/pages/architecture/hexagonal.md`: what goes in `core`, `adapters` and `entrypoints`, how ports and adapters meet, and the steps for moving a legacy module into the layers and recording it with `numenor baseline --shrink`.
- `kit/guidance-section.md`: the "Coding standards" section for `CLAUDE.md`/`AGENTS.md` (point to `docs/coding-standards.md`, run `npm run check` before finishing, never loosen the standard or run `numenor approve-loosening`).
- `kit/standards-link-block.md`: the link block for the top of `docs/coding-standards.md`.

A test computes, for every (language, pattern) pair the kit ships, the pages that project receives plus the guidance section, as characters divided by 4, and fails above 3,000. No rule a preset already enforces appears in prose.

**Blocked by:** 02

**Status:** done

- [x] The five files exist and cite `docs/research/` where a choice needs a reason
- [x] The budget test passes, and fails when a page is padded past the budget (tested, then reverted)
- [x] No page names a real project; examples use `myapp`

## Comments

- The budget measure lives in `src/core/budget.ts` (pure); `test/budget.test.ts` reads the shipped kit files and checks it. The pages plus guidance section come to about 1,900 tokens against the 3,000 budget. The "padded past the budget" case is a permanent test that pads in memory, instead of editing a page and reverting.
- The pages cite the research by its URL in the public repo, since `docs/research/` does not exist in adopting projects (fixed in review).
- `kit/standards-link-block.md` is not counted, as the spec counts only pages plus the guidance section. Its links assume `docs/coding-standards.md` and `.numenor/pages/`, so they are relative (`../.numenor/pages/...`).
- The pages' wording is for a human to check by eye.
