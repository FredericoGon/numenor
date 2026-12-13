# 07: The TypeScript kit page and adoption docs

**What to build:** Spec "Kit page" and story 12. Write `kit/pages/typescript.md`: only the judgement calls no tool checks (model data as readonly types, parse external data once at the adapter, ports as interfaces owned by the core, prefer narrow types over `any`, how to write a suppression), the TypeScript counterpart of `python.md`. `init --typescript` copies it, links it from the standards page and the guidance section, and the adoption ADR names the TypeScript tools. The context budget test covers a TypeScript project.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] A TypeScript adoption gets the principles, TypeScript and hexagonal pages and no Python page
- [ ] The budget test passes for both languages
