# The hexagonal pattern in Java: three packages and generated ArchUnit rules

**Status:** accepted (2026-12-14). The rules belong to the architecture part of the kit; the Java page does not mention them.

**Update (2026-12-15):** after running the rules (ticket 02 of the Java preset): a fifth rule keeps the core off legacy code, `java.net.URI` and `java.io.Serializable` are allowed in the core, and every rule passes on an empty layer.

ADR 0005's three layers become packages under the project's base package (`numenor.json` `package`, for example `com.myapp`): `core`, `adapters.<system>` and `entrypoints`. The names are fixed, as in the other languages. Code that exists at adoption stays where it is, outside the layers, and is listed as legacy; new code goes in the layers. A project's own architecture tests stay as they are next to the kit's.

The rules are ArchUnit tests generated into `.numenor/` from `numenor.json`, as dependency-cruiser's config is, and run as their own check step. They apply to production classes in the layers:

1. direction: `layeredArchitecture()` with entrypoints → adapters → core;
2. the core does not depend on the outside world. The rule is a denylist by category, the dependency rule of `CONTEXT.md` in package form: persistence (`jakarta.persistence`, `javax.persistence`, `java.sql`, `org.springframework.data`, `org.springframework.ldap`), web and servers (`jakarta.servlet`, `org.springframework.web`), HTTP clients and RPC (`java.net`, `org.springframework.web.client`, Feign), the filesystem (`java.io`, `java.nio.file`), and framework behaviour (`org.springframework.transaction`, `org.springframework.security`). Marker annotations such as `org.springframework.stereotype` and the logger `org.slf4j` are not on it. Lombok is compile-time only and never shows in the classes. An unlisted library passes until the kit's list names its category. Two classes in the listed packages are allowed, because neither does any I/O: `java.net.URI`, an identifier, and `java.io.Serializable`, a marker. Everything else there stays banned, `java.io.IOException` included;
3. adapters do not depend on each other, and each lives in its own package;
4. no cycles between core packages;
5. the core does not depend on anything else under the base package. This is what keeps it off legacy code, which rule 1 does not see because it only looks at the three layers.

Every rule allows an empty layer (`allowEmptyShould(true)`): right after adoption the layers hold only `package-info.java`, and ArchUnit fails a rule that checks no class.

Whether the core reads the clock or the environment directly (`Instant.now()`, `System.getenv`) is on the Java page as judgement, as for Python and TypeScript, not a tool rule. The full list is in `.scratch/java-preset/design.md` §2. Legacy code is exempt, except that the core may not depend on it (rule 5).

`onionArchitecture()` is not used: it has an application layer that ADR 0005 rejected ("use cases live in the core"). ADR 0005 is unchanged; this applies it to Java.

## Considered options

- **ArchUnit's library as a published Maven artifact of Númenor**: rejected; a second distribution channel next to npm.
- **Rules written by hand in each project**: rejected; they would drift, and the check could not tell a loosened rule from a kit rule.
- **An allowlist of JDK packages for the core**: rejected after discussion; it forces a list of allowed packages on every project and rejects harmless ones. The category denylist states the rule that matters and is broader.
- **A mapping from a project's existing packages to the layers**: rejected; the rules would fail at once on existing JPA and Spring Data use, and every existing file would need an exclusion. The ratchet works as designed with fixed names.
- **A fully pure core with no Spring annotations**: rejected; moving use cases out of component scanning is a large change per class for no extra protection.
- **`freeze` for the layer rules**: rejected (ADR 0014).
- **No exceptions to the `java.net` and `java.io` ban**: rejected; it would keep plain values such as a `URI` field out of the core without protecting anything.
- **Let a project extend the core rule's list**: not needed; a denylist is extended by the kit, not by projects.
