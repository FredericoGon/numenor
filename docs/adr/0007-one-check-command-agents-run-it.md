# One check command, and agents run it because the project says so

Every adopted project gets one command, `npm run check`, which runs `numenor check`: format check, lint, type check, import rules and tests, printing each tool's command as it goes, plus the ratchet's checks (ADR 0003). Because the kit runs the tools itself, an upgrade can add a check without editing the project's scripts. *(ADR 0016 changes what it prints: one line per step, with the full output in a log.)*

Adoption adds to the project's `CLAUDE.md` a pointer to its standards page and the instruction to run the check before finishing. Isengard's roles already follow a project's guidance, so Isengard needs no change. Having Isengard run the check itself before opening a pull request is a separate idea, outside Númenor.

## Considered options

- **A plain script listing the tool commands**: rejected; every upgrade that adds a check would have to edit it.
- **Isengard runs the check as a gate in v1**: deferred; it is a change to Isengard and gets its own grilling.
