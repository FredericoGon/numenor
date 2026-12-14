# A Java project is driven through Maven, with the kit's build configuration in an inactive profile

**Status:** accepted (2026-12-14).

Python pins its tools in the `numenor` dependency group and TypeScript in `devDependencies` (ADR 0002). Java has no such place: plugin versions and compiler flags live in the build file. Error Prone is not a goal at all but `maven-compiler-plugin` configuration, so a command-line flag cannot add it (research §1).

Maven first. `init` adds a `numenor` profile to `pom.xml`, between Númenor markers, never active by default. It holds the pinned plugin versions and their configuration; the config files it points at (`checkstyle.xml`, the Error Prone flags) are in `.numenor/`. `numenor check` runs each step as `mvn -B -ntp -Pnumenor <goal>` in the project folder, using the project's `mvnw` when it has one and `mvn` from the path otherwise; `init` does not create a wrapper. The marked region and `.numenor/` are kit-owned: the check compares them with what the installed kit generates, and `upgrade` rewrites them.

The profile keeps the project's own `mvn package`, its IDE import and its CI build free of the stricter compiler and of baselines they know nothing of, the same reason the kit's `tsconfig` is used only by the check (ADR 0010). It also means the check does not run in a CI that builds with its own fixed Maven command. For now the check runs on a laptop or in an agent's session through `npm run check`. A separate CI workflow for it is a later ticket.

The preset constrains the tools it runs. It never constrains the project's own dependencies or build: the parent pom, Spring Boot, JUnit 5 or 6, Lombok, MapStruct and the compile target stay the project's.

Details that follow from how real poms differ:

- The text edit of `pom.xml` must keep the file's own indentation (tabs or spaces) and leave its comments alone.
- The Error Prone `--add-exports` and `--add-opens` flags go in the profile, as `-J` compiler arguments with the compiler forked, so no `.mvn/jvm.config` is created. This is what the Error Prone installation page describes for a forking compiler; ticket 02 checks it.
- Error Prone and NullAway join the project's existing `annotationProcessorPaths` list, which holds Lombok, MapStruct and `lombok-mapstruct-binding` in different orders in different projects. The profile adds to the list and never reorders it. Ticket 02 checks that the processors work together.
- The base branch is a setting (`--base-branch`); a project may branch from something other than the default branch.
- v1 supports a single-module project. A module in a repository subfolder is fine (ADR 0011).

A project still needs a minimal `package.json` for `npm run check`, as Python projects have now.

## Considered options

- **Gradle first, with an init script** (`-I .numenor/numenor.init.gradle`): no build file would be edited at all. Not chosen: one build tool is enough to start with, and I could not verify that an init script can apply Error Prone's plugin. A second build tool can come behind the same step interface.
- **Both Maven and Gradle in v1**: rejected; two integrations before one is proven.
- **A standalone `.numenor/pom.xml` run with `-f`**: rejected; it would need the project's whole dependency set to compile.
- **Edit the project's plugin configuration in place** (no profile): rejected; the strict compiler would then apply to the project's own build, and the check could not tell the kit's configuration from the project's.
- **Generate a Maven wrapper at adoption**: rejected; a project without one does not need it, so it would be a build file nobody asked for.
- **Make the check part of the project's CI build** (bind the plugins to `verify` outside a profile): rejected for now; the baselines and the stricter compiler would then apply to a pipeline the project may not own.

## Decision

Maven first, `mvn` or the project's `mvnw`, the `numenor` profile, single module. The check runs locally and in agent sessions; a CI job is a later, separate change.
