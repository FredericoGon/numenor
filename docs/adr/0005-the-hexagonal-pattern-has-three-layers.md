# The hexagonal pattern has three layers: core, adapters, entrypoints

Clean Architecture, DDD's isolated domain and hexagonal ports and adapters rest on one dependency rule: the core never depends on the outside world. The rule holds in every kind of project, but how much structure it needs does not, so Númenor separates the generic principles (one page every project gets) from patterns (one per kind of project), and each project records its pattern in an ADR at adoption.

v1 has one pattern, hexagonal, for back ends, command-line tools and libraries, with three layers enforced by import rules (import-linter in Python, dependency-cruiser in TypeScript):

- **core**: the domain and its use cases. It owns the ports and imports neither of the other layers, nor I/O libraries.
- **adapters**: one module per external system, implementing the core's ports.
- **entrypoints**: the CLI or other ways in. They wire adapters into the core and hold no logic.

## Considered options

- **Hexagonal for every project**: rejected; ports at every boundary are ceremony in a small app, and front-end frameworks have their own boundaries. A light pattern and a front-end pattern come after v1.
- **A separate application layer between core and adapters**: rejected; extra ceremony for projects this size. Use cases live in the core.
- **Fewer than three layers**: rejected; they cannot express the dependency rule.
