# Java

Only what the presets (Spotless, Error Prone, NullAway, Checkstyle) do not check. Reasons: [docs/research/java-standards.md](https://github.com/FredericoGon/numenor/blob/main/docs/research/java-standards.md).

## Types and data

- Model data as `record`s (or enums) and variants as `sealed` interfaces. Do not pass untyped `Map`s or tuples between modules.
- Parse and validate external data once, at the adapter, into core types. The core trusts its types and does not re-check them.
- Express absence with JSpecify `@Nullable` on fields and parameters, and use `Optional` for return values only — never for fields or method parameters.

## Errors

- Core throws unchecked exceptions named for the domain (`PaymentDeclinedException`), not for the mechanism.
- Adapters catch `IOException`, `SQLException` and library exceptions and throw the core's, always passing the cause. No checked exception crosses a port.
- Catch an exception only where you can act on it. When adding context and rethrowing, pass the original cause.
- Throw a specific exception, never `Exception` or `RuntimeException` itself, and catch the narrowest type. Log an exception or rethrow it, not both. After catching `InterruptedException`, restore the interrupt or rethrow.

## Design

- Pass collaborators through constructors; no static singletons, field injection or service locators.
- Prefer composition over inheritance. Inherit only to implement an interface or an exception hierarchy.
- Keep classes and members package-private by default; `public` is the surface other layers use.
- Write an `interface` only for a port (or a `sealed` domain variant); do not add `Foo`/`FooImpl` pairs for internal classes.
- Time, randomness and the environment reach the core through a port (`Clock`, an ID generator, a config value), not `Instant.now()`, `UUID.randomUUID()` or `System.getenv()`.
- In Spring, stereotype annotations (`@Service`, `@Component`) on core classes are tolerated; keep framework wiring (`@Configuration`, `@Bean`, `@Value`, `@ConfigurationProperties`) in adapters and entrypoints.
- In Spring, make `@Transactional`, `@Async` and `@Cacheable` methods public and call them from another bean: a call through `this` skips the proxy.
- URLs, hosts, paths and credentials are configuration: bind them at the edge and pass them in. Outside annotations such as `@GetMapping`, none is a literal in the code, even when an external contract fixes it.
- Keep methods short and flat: extract a named method before a third level of nesting, and do not nest ternaries, `switch`es or `try` blocks. Split a class before it collects many fields, methods or dependencies.
- Make fields `private final`. Copy arrays and mutable collections on the way in and out (`List.copyOf`). Keep no mutable static state, and no per-request state in shared beans.
- Use `java.util.concurrent` (executors, latches, atomics, concurrent collections), not raw threads, `wait`/`notify`, `synchronized`, `volatile` references or hand-written lazy initialisation.
- Bind parameters instead of joining text into SQL or shell commands. Do not switch off TLS, certificate, CSRF or HTML-escaping protection. Mark cookies `Secure` and `HttpOnly`. Use `SecureRandom` and a vetted library for passwords, tokens and encryption.

## Javadoc and suppressions

- Javadoc on public types, ports and use cases states what callers cannot read from the signature: nullability subtleties, thread-safety or domain exceptions thrown.
- Where a suppression is unavoidable, name the exact check in `@SuppressWarnings("CheckName")`, keep it on the smallest scope, and give a one-line reason beside it; never use broad suppressions (`"all"`) or `@NullUnmarked` to silence a package. A new suppression is a loosening a human approves.

## Tests

- Test names state the behaviour: `declinedCardLeavesOrderUnpaid` (or `@DisplayName`).
- Use a hand-written in-memory fake of a port before Mockito. Mocking ties a test to how a class calls its collaborator, so a refactor breaks it.
- Build test data with small helpers in the test, not a shared fixture that hides what the test depends on.
- Use `@ParameterizedTest` for inputs of one behaviour. Do not combine different behaviours into one parameterized test.
- Share one JUnit contract test (an interface or abstract base class) between the fake and the real adapter.
- Tests never depend on real time, randomness or sleeping: use a fixed `Clock` and fixed data. Hold a slow fake on a `CountDownLatch` that the test releases, and poll for an asynchronous result (Awaitility).
- Every test asserts an outcome, with the most specific assertion. Inside `assertThrows`, make exactly one call that can throw and build everything else before it, or the test can pass because the setup threw.
