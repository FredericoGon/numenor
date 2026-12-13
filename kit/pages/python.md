# Python

Only what the presets (Ruff, basedpyright, import-linter) do not check. Reasons: [docs/research/python-standards.md](https://github.com/FredericoGon/numenor/blob/main/docs/research/python-standards.md).

## Types and data

- Model data as frozen dataclasses (or enums) with named fields. Do not pass `dict` or tuples between modules.
- Parse and validate external data once, at the adapter, into those types. The core trusts its types and does not re-check them.
- Write ports as `typing.Protocol` classes owned by the core. Adapters match them structurally and never import the core's port to subclass it.
- Prefer a narrow type over `Any`. Where a suppression is unavoidable, name the rule and give the reason on the same line: `# noqa: E501` or `# pyright: ignore[reportAny]`, never a bare `# noqa` or `# type: ignore`. A new suppression is a loosening a human approves.

## Errors

- Core code raises exceptions named for the domain (`PaymentDeclined`), not for the mechanism.
- An adapter catches its library's exceptions and raises the core's. A caller of a port never sees `OSError` or an HTTP library's error.
- Catch an exception only where you can do something about it. Add context when re-raising, using `raise ... from error`.

## Design

- Pass collaborators in through the constructor or function arguments. A module-level singleton or global state is a hidden dependency.
- Prefer composition over inheritance. Inherit only to implement a `Protocol` or an exception hierarchy.
- Keep `__init__.py` empty or a small, deliberate public surface. Importers use the package's public names, not its internal modules.
- A function takes plain values, not the whole config object or request when it uses one field.

## Tests

- Test names state the behaviour: `test_declined_card_leaves_order_unpaid`.
- Use a hand-written in-memory fake of a port before `unittest.mock`. Patching with `mock.patch` ties a test to the code's imports, so a refactor breaks it.
- Build test data with small helpers in the test, not a shared fixture that hides what the test depends on.
- Parametrize inputs of one behaviour. Do not parametrize different behaviours into one test.
