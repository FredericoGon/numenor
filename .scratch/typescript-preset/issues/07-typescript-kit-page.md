# 07: The TypeScript kit page and adoption docs

**What to build:** Spec "Kit page" and story 12. Write `kit/pages/typescript.md`: only the judgement calls no tool checks (model data as readonly types, parse external data once at the adapter, ports as interfaces owned by the core, prefer narrow types over `any`, how to write a suppression), the TypeScript counterpart of `python.md`. `init --typescript` copies it, links it from the standards page and the guidance section, and the adoption ADR names the TypeScript tools. The context budget test covers a TypeScript project.

**Blocked by:** 02

**Status:** done

- [x] A TypeScript adoption gets the principles, TypeScript and hexagonal pages and no Python page
- [x] The budget test passes for both languages

## Comments

- `kit/pages/typescript.md` cites `docs/research/typescript-expo-nextjs-standards.md`. `kit/typescript/standards-link-block.md` links the TypeScript page. The guidance section is shared with Python.
- `kit/pages/architecture/hexagonal.md` was made language-neutral (port = `Protocol` or `interface`; layers named without the Python package prefix).
- `init --typescript` now writes the three pages, `CLAUDE.md`/`AGENTS.md` guidance (in the repository root), `docs/coding-standards.md` and the adoption ADR. The ADR's starting baseline lists only legacy modules, as the other baselines are later tickets. No `.coverage` gitignore entry for TypeScript.
- The budget test covers `typescript/hexagonal` through `KIT_PAIRS`.
