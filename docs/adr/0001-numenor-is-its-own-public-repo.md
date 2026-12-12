# Númenor is its own public repo, separate from Isengard

Númenor lives in its own repo and npm package, not next to Isengard and Palantír. Those two share a repo because their features usually change together; Númenor changes on its own timeline, and it applies just as much to code a person writes by hand as to code an agent writes, so it must not depend on Isengard. Isengard's roles already read a project's coding standards through its guidance, so no coupling is needed.

The repo is public so projects can install the kit without credentials: a private kit would need a token passed into every agent sandbox and install step. The cost is that nothing here may name the projects that adopt it, which a generic kit needs anyway.

## Considered options

- **A folder next to Isengard in the same repo**: rejected; the kit isn't tied to agent runs and versions on its own.
- **Part of Isengard (`isengard init --standards`)**: rejected for the same reason, and because projects without Isengard should be able to adopt it.
- **A private repo**: rejected because of the credentials every sandbox would need.
