# Númenor

The standard others are measured against: a coding-standards kit for TypeScript and Python projects, so code quality, architecture and standards are held the same way in every project, whoever writes the code (a person or an AI agent).

A project adopts Númenor once. Everything the kit brings is committed into the project, so every clone, branch and agent sandbox has it:

- **Checks** a tool enforces: formatting, lint, strict type checking, architecture (import) rules and tests, all run by one command, `numenor check`.
- **Short written standards** for the judgement calls no tool can make: the principles, the language's rules, and the project's chosen architecture pattern.
- **A ratchet** for existing code: today's violations are recorded as a baseline that can only shrink, so new code meets the standard from day one.

Status: being designed. See `CONTEXT.md`, `docs/adr/` and `.scratch/`.

## License

MIT
