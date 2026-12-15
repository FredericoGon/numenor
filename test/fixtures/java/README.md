# Java tool fixtures

Small generic Maven projects and real tool outputs captured in ticket 02 (spike) as replay input for tickets 04 and 05. Kept outside `test/fixtures/projects/` because `npm run fixtures` adopts every directory there as a Python project.

## Projects (`projects/`)

- `boot3-clean/`: Spring Boot 3.5.16, JDK 21, JUnit 5, Lombok + MapStruct + `lombok-mapstruct-binding`, clean hexagonal layout (`com.myapp.core`, `com.myapp.adapters.memory`, `com.myapp.entrypoints`).
- `boot4-junit6/`: Same layout on Spring Boot 4.2.0 and JUnit 6 (resolving JSpecify transitively via `spring-core`).
- `boot3-fresh-adoption/`: Only `@NullMarked` `package-info.java` in `core`, `adapters` and `entrypoints`, plus a legacy class (`com.myapp.legacy.OldService`).
- `boot3-violations/`: Deliberate formatting, Error Prone (default-error and default-warning), NullAway, Checkstyle and OpenAPI-style generated-source (`openapi-fixture/`) violations.
- `tab-comments-pom/`: Tab-indented `pom.xml` with comments before, inside and after `<project>`, plus a commented-out `<profiles>` block.
- `subfolder-repo/`: Maven project in a `service/` subfolder with Maven Wrapper (`mvnw`).
- `older-archunit/`: Existing `archunit-junit5:1.3.0` dependency and project-owned `ProjectArchTest` next to the profile's `archunit:1.5.1`.
- `lombok-order-b/`: Reversed `annotationProcessorPaths` order (`mapstruct-processor` before `lombok` and `lombok-mapstruct-binding`).

## Captured outputs (`captured/`)

- `java-tools.json`: Scrubbed real `stdout`, `stderr`, `exitCode` and exact commands for Spotless, Error Prone + NullAway, Checkstyle, ArchUnit (JUnit 5, JUnit 6, fresh adoption, violations), Surefire, `dependency:tree` and `./mvnw`.
- `checkstyle-result-clean.xml` and `checkstyle-result-violations.xml`: Real `target/checkstyle-result.xml` reports from Checkstyle 14.5.0.
