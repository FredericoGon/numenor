# Clean Code, Clean Architecture, SOLID, DDD and Hexagonal Architecture as code standards

Researched 2026-12-06. Every claim links to its source; link keys are defined in [Sources](#6-sources). Primary sources are the authors' own pages: Robert C. Martin's blog, Eric Evans' *DDD Reference* (CC BY 4.0) and Alistair Cockburn's article. Points that come only from the books (*Clean Code*, *Clean Architecture*, the DDD "blue book") are marked **(book, not verified against a primary online source)**. Lines marked **(synthesis)** are my recommendation, not a statement from any one source.

Comparison inputs: the TypeScript research ([TSR]) and the finished Python research ([PYR]), plus the `codebase-design` ([SK-CD], [SK-DEEP]) and `domain-modeling` ([SK-DM], [SK-CTX], [SK-ADR]) skills.

---

## 1. Summary

**Yes, the coding standards need a short, language-agnostic section, but it should hold only judgement rules. Each language's tool config should absorb everything else.**

- **Mechanical rules are already tooled, but mostly switched off.** Function size, complexity, parameter count, nesting, empty catches, throwing non-errors, dead code, formatting and casing conventions all have ESLint, typescript-eslint or Ruff rules ([ESL-cx], [ESL-mlpf], [ESL-mp], [ESL-md], [RUFF-set]). However, the size and complexity rules are **not in Ruff's default set** ([RUFF-def]), and neither research file turns them on for TypeScript. They belong in the kit's shared lint config, not in prose.
- **The dependency rule is fully enforceable.** That covers Clean Architecture's "dependencies point inwards", DDD's "isolate the domain", hexagonal's "inside knows nothing of adapters", and bounded contexts as independent modules. Both research files already name the tools: dependency-cruiser or eslint-plugin-boundaries for TypeScript, and import-linter for Python ([TSR] §8, [PYR] §7). What is missing is a *standard rule set* per project kind.
- **Most of what makes these bodies of work valuable is not checkable.** That includes naming in the domain's language, what a module is "responsible to", choosing aggregates and bounded contexts, where to put a seam, and when *not* to apply DDD or hexagonal at all. None of the language standards cover these. The two skills cover part of them: `domain-modeling` covers ubiquitous language and context maps, and `codebase-design` covers seams, adapters, deep modules and testing through the interface. So the written section should be short, point at the skills, and only add what they don't say.
- **Some advice is contested and should not be written as law.** This includes tiny functions, "comments are failures", and TDD as the only discipline (see [§5](#5-contested-points)). The kit should use generous thresholds and state the stance it takes.

---

## 2. Takeaways as candidate code standards

**Legend**
- **Tool**: enforceable by a named rule.
- **Judgement**: needs a written rule for a human or reviewer agent.
- **Tool (partial)**: a tool catches the mechanical half only.

### 2.1 Clean Code (Robert C. Martin)

Almost all of *Clean Code* is in the book only. Martin's blog does not restate the chapter rules. Several points are independently backed by Evans' *DDD Reference*, which is cited where it applies.

| # | Candidate standard | Source | Enforcement |
|---|---|---|---|
| CC1 | Names reveal intent; no abbreviations, encodings or type prefixes. | (book, not verified). Evans independently: "Name classes and operations to describe their effect and purpose, without reference to the means" ([DDDR], *Intention-Revealing Interfaces*) | **Judgement**. Casing alone is **Tool**: `@typescript-eslint/naming-convention` ([TSE-nc]); Ruff `N` / pep8-naming ([PYR] §3) |
| CC2 | A function does one thing at one level of abstraction. | (book, not verified). Martin restates "One Thing" in the debate ([APOSD]) | **Judgement** |
| CC3 | Functions stay below a size and complexity ceiling (kit default: about 40-50 lines, cyclomatic complexity of 10). | (book, not verified, for "small"). Google's guides use about 40 lines as a signal ([TSR] §4, [PYR] §5) | **Tool**: ESLint `max-lines-per-function` (default 50), `complexity` (default 20), `max-depth` (default 4) ([ESL-mlpf], [ESL-cx], [ESL-md]); Ruff `C901` (`max-complexity` 10), `PLR0915` (50 statements), `PLR0912` (12 branches) ([RUFF-set]). None of these are on by default ([RUFF-def]) |
| CC4 | At most 3-4 parameters; group related ones into an object. | (book, not verified) | **Tool**: ESLint `max-params` (default 3) ([ESL-mp]); Ruff `PLR0913` (default 5) ([RUFF-913], [RUFF-set]) |
| CC5 | No boolean flag parameters that switch behaviour; split the function or use an enum or keyword argument. | (book, not verified) | **Tool** in Python: Ruff `FBT001` ([RUFF-FBT]). **Judgement** in TypeScript (no rule in [TSR]) |
| CC6 | A function either changes state or answers a question, not both (command-query separation). | (book, not verified). Evans: "Strictly segregate commands ... into very simple operations that do not return domain information" ([DDDR], *Side-Effect-Free Functions*) | **Judgement** |
| CC7 | Comments explain *why* and non-obvious constraints, not *what*; never commit commented-out code. | (book, not verified, for Martin's position). Contested, see §5 | Commented-out code: **Tool** in Python, Ruff `ERA001` (not default, [RUFF-def]). The rest is **Judgement** |
| CC8 | Formatting is fully automatic and never discussed in review. | (book, not verified, for Martin's formatting chapter) | **Tool**: Prettier / Biome; `ruff format` ([TSR] §3, [PYR] §3) |
| CC9 | Errors are signalled with exceptions (or typed results), never swallowed; no empty catch; only `Error` objects are thrown. | (book, not verified). The Google TS guide says the same ([TSR] §4) | **Tool**: ESLint `no-empty`, typescript-eslint `only-throw-error` / type-checked configs ([TSR] §2); Ruff `E722`, `BLE001`, `S110` (all in the default set, [RUFF-def]) |
| CC10 | Absence is modelled in the type (`T \| undefined`, `Optional[T]`), never as an unchecked `null`. | (book, not verified, for "don't return/pass null") | **Tool**: TS `strict` + `noUncheckedIndexedAccess` ([TSR] §1); `mypy --strict` / ty ([PYR] §4) |
| CC11 | Tests are fast, independent and repeatable, and run in CI on every change. | (book, not verified, for F.I.R.S.T.). Martin: "You shouldn't need the web server running in order to run your tests" ([SCREAM]) | **Tool (partial)**: CI test gate + coverage threshold ([TSR] §9, [PYR] §6). Independence is **Judgement** |
| CC12 | No unused code: imports, variables, parameters, exports. | (book, not verified) | **Tool**: Ruff `F401` / `F841` ([PYR] §3); TS `noUnusedLocals` (off in `tsc --init`, [TSR] §1) or typescript-eslint `no-unused-vars` |
| CC13 | Classes are small and cohesive (see SRP). | (book, not verified) | **Judgement** |

### 2.2 Clean Architecture (Robert C. Martin)

| # | Candidate standard | Source | Enforcement |
|---|---|---|---|
| CA1 | Source dependencies point only inward: domain ← use cases ← adapters ← frameworks/drivers. | "source code dependencies can only point inwards" ([CA]) | **Tool**: dependency-cruiser `forbidden`, eslint-plugin-boundaries, `no-restricted-imports` ([TSR] §8); import-linter `layers` ([PYR] §7) |
| CA2 | Domain and use-case code import no framework, database, HTTP or UI library. | "The Web is a detail. The database is a detail." ([CA]); "Frameworks are tools to be used, not architectures to be conformed to" ([SCREAM]) | **Tool**: import-linter `forbidden` with `include_external_packages`, Ruff `TID251` ([PYR] §7); dependency-cruiser rule on the package path; Next `server-only` for the server/client split ([TSR] §6) |
| CA3 | When control flows outward, the inner layer owns the interface and the outer layer implements it (dependency inversion). | ([CA], "Crossing boundaries") | **Judgement** (the import rule in CA1 detects the violation, not the fix) |
| CA4 | Only simple data crosses a boundary (DTOs, arguments), shaped for the inner circle; no ORM rows or framework objects. | "it is always in the form that is most convenient for the inner circle" ([CA]) | **Tool (partial)**: CA2 stops imports of ORM types. Shape is **Judgement** |
| CA5 | The top-level folder structure names the use cases or features, not the framework. | ([SCREAM]) | **Judgement** (Expo and Next.js force a `src/app` route folder; keep it thin, [TSR] §5-6) |
| CA6 | Use cases are testable without the web server, database or UI. | ([SCREAM]) | **Judgement**, made checkable by CA2 |
| CA7 | The four circles are a schema; use as many layers as the project needs, but the dependency rule always holds. | "No, the circles are schematic." ([CA]) | **Judgement** |
| CA8 | No dependency cycles between modules (Acyclic Dependencies Principle). | (book, not verified; the butunclebob.com article that lists the package principles refused connections, see §6) | **Tool**: dependency-cruiser `no-circular` (an `--init` default, [TSR] §8); import-linter `acyclic_siblings` / `independence` ([PYR] §7) |

### 2.3 SOLID (Robert C. Martin)

| # | Candidate standard | Source | Enforcement |
|---|---|---|---|
| S1 (SRP) | Each module answers to one actor: code changed for different people or reasons is separated, and code changed together lives together. | "each software module should have one and only one reason to change"; "This principle is about people"; "Gather together the things that change for the same reasons. Separate those things that change for different reasons." ([SRP], 2014; restated in [SOLID20], 2020). The wording "responsible to one actor" is from *Clean Architecture* (book, not verified) | **Judgement** |
| S2 (OCP) | New variants are added by adding code (a new adapter, strategy or plugin), not by editing a growing `switch` in core code; plugins depend on the core, never the reverse. | "You should be able to extend the behavior of a system *without having to modify that system*"; "The system doesn't know about the plugins. The plugins know about the system." ([OCP]) | **Judgement**. The direction half is **Tool** via CA1 |
| S3 (LSP) | Every implementation of an interface honours its contract (inputs, outputs, errors, invariants), so callers never type-check the implementation. | "A program that uses an interface must not be confused by an implementation of that interface." ([SOLID20]) | **Tool (partial)**: type checkers catch incompatible signatures ([TSR] §1, [PYR] §4). Behaviour is **Judgement**; shared contract tests run against every adapter |
| S4 (ISP) | Interfaces are shaped for their clients; no client depends on methods it does not use. | "Keep interfaces small so that users don't end up depending on things they don't need." ([SOLID20]) | **Judgement** |
| S5 (DIP) | High-level policy depends on abstractions it owns, not on low-level details. | "Depend in the direction of abstraction. High level modules should not depend upon low level details." ([SOLID20]) | **Tool (partial)**: CA1/CA2 import rules |

### 2.4 Domain-Driven Design (Eric Evans)

All quotes are from the *DDD Reference* ([DDDR]). It summarises the 2004 book plus terms added later; Domain Events, Partnership and Big Ball of Mud are marked "New term introduced since the 2004 book".

| # | Candidate standard | Source | Enforcement |
|---|---|---|---|
| D1 | Code uses the project glossary's terms (classes, functions, modules, events), and a term change is a model change. | "Commit the team to exercising that language relentlessly in all communication within the team and in the code"; "a change in the language is a change to the model" (*Ubiquitous Language*) | **Judgement**. Already covered by `CONTEXT.md` in [SK-DM] / [SK-CTX] |
| D2 | Each bounded context is explicit (named, in its own module) and keeps one consistent model; terms are not shared across contexts by accident. | "Explicitly define the context within which a model applies ... physical manifestations such as code bases and database schemas" (*Bounded Context*) | **Judgement** to choose. Isolation is **Tool**: import-linter `independence`, dependency-cruiser `forbidden` between context folders |
| D3 | Relations between contexts are written down (context map) with the translation at each point of contact. | "Describe the points of contact between the models, outlining explicit translation for any communication" (*Context Map*) | **Judgement**. Covered by `CONTEXT-MAP.md` in [SK-CTX] |
| D4 | The domain model lives in one layer, free of infrastructure, UI and application logic. | "Isolate the expression of the domain model and the business logic, and eliminate any dependency on infrastructure, user interface, or even application logic" (*Layered Architecture*) | **Tool**: same as CA1/CA2 |
| D5 | Entities are defined by identity, with an explicit equality or ID operation. | "make this primary to its definition in the model ... Define an operation that is guaranteed to produce a unique result for each object" (*Entities*) | **Judgement** |
| D6 | Value objects are immutable, carry behaviour, and have no identity. | "Treat the value object as immutable. Make all operations Side-effect-free Functions" (*Value Objects*) | **Tool (partial)**: TS `readonly` / `Readonly<T>`; Python `@dataclass(frozen=True)` checked by the type checker. Choosing what is a value object is **Judgement** |
| D7 | Outside code holds references only to an aggregate's root; the root enforces the aggregate's invariants; one transaction changes one aggregate, and other aggregates are updated asynchronously. | "allow external objects to hold references to the root only"; "Within an aggregate boundary, apply consistency rules synchronously. Across boundaries, handle updates asynchronously." (*Aggregates*) | **Judgement**. Root-only access is **Tool (partial)**: import-linter `protected` / `private_modules` ([PYR] §7), dependency-cruiser rules on internal paths |
| D8 | Repositories exist only for aggregate roots, expose collection-like methods in domain terms, and hide the storage technology. | "Provide repositories only for aggregate roots that actually need direct access"; "select objects based on criteria meaningful to domain experts" (*Repositories*) | **Judgement** |
| D9 | Complex creation goes through a factory that builds a whole, valid aggregate. | "Create an entire aggregate as a piece, enforcing its invariants." (*Factories*) | **Judgement** |
| D10 | Domain operations that belong to no entity or value object are stateless domain services named in the glossary. | "add an operation to the model as a standalone interface declared as a service ... Give the service a name, which also becomes part of the ubiquitous language" (*Services*) | **Judgement** |
| D11 | Meaningful domain happenings are modelled as named, immutable event objects, distinct from technical events. | "Represent each event as a domain object. These are distinct from system events" (*Domain Events*) | **Judgement** |
| D12 | Integrating with a foreign model (an external API or legacy system) goes through an anti-corruption layer that translates into our model; nothing else imports the foreign client. | "create an isolating layer to provide your system with functionality of the upstream system in terms of your own domain model" (*Anticorruption Layer*) | **Tool**: "only `acl/` may import the external SDK" with import-linter `protected` or a dependency-cruiser `forbidden` rule. Where to draw it is **Judgement** |
| D13 | Modelling effort goes to the core domain; generic subdomains stay simple, and messy areas are fenced off rather than modelled. | *Core Domain*, *Generic Subdomains*, *Big Ball of Mud* ("Do not try to apply sophisticated modeling within this context") | **Judgement** |
| D14 | Invariants and post-conditions are stated, and are tested when the language cannot assert them. | "If assertions cannot be coded directly in your programming language, write automated unit tests for them." (*Assertions*) | **Judgement**, backed by tests |

### 2.5 Hexagonal Architecture / Ports and Adapters (Alistair Cockburn)

| # | Candidate standard | Source | Enforcement |
|---|---|---|---|
| H1 | The application core can be driven equally by a UI, a CLI, another program or a test, and runs without its real devices or database. | Intent: "Allow an application to equally be driven by users, programs, automated test or batch scripts" ([HEX]) | **Judgement**, checkable through H4 |
| H2 | A port is a purposeful conversation defined by the application in its own terms; adapters translate it to a specific technology. | "A port identifies a purposeful conversation"; an adapter "converts the API definition to the signals needed by that device" ([HEX]) | **Judgement** (where the seam goes: [SK-CD]) |
| H3 | Driving (primary) adapters call in; driven (secondary) adapters are called by the core through ports the core owns. | A primary actor "drives the application"; a secondary actor is one "that the application drives" ([HEX]) | **Tool**: adapters → core only, never core → adapters (CA1) |
| H4 | Use cases are tested through the driving port, with in-memory adapters for driven ports. | "The natural test adapter to substitute for a secondary actor such as a database is a mock"; FIT as a primary test adapter ([HEX]). [SK-DEEP]: "Tests use an in-memory adapter" | **Judgement**; a test-layout convention |
| H5 | Keep a small number of ports (Cockburn favours "two, three or four"). | ([HEX]) | **Judgement** |
| H6 | Add a port only where something actually varies; a production adapter plus a test adapter counts. | (synthesis, consistent with [HEX]'s test adapters and [SK-DEEP]: "Don't introduce a port unless at least two adapters are justified (typically production + test)") | **Judgement** |

---

## 3. Comparison table

Columns:
- **TS** / **Python**: what [TSR] / [PYR] and their tools already cover.
  - **Covered**: a recommended tool or config already enforces it.
  - **Tool exists, off**: a rule exists but is neither on by default nor recommended in the research.
  - **Partly**: only the mechanical half is enforced.
  - **No**: not covered at all.
- **Skills**: overlap with [SK-CD] / [SK-DM].

| Standard | TS | Python | Skills |
|---|---|---|---|
| CC1 names reveal intent | Partly (casing via `naming-convention`, not in the research's configs) | Partly (Ruff `N`, not default) | [SK-DM] teaches domain terms, with `_Avoid_` lists for synonyms |
| CC2 one thing, one abstraction level | No | No | **Tension**: [SK-CD] favours deep modules; small private helpers are fine *inside* a module |
| CC3 size / complexity ceiling | Tool exists, off (`max-lines-per-function`, `complexity`, `max-depth`) | Tool exists, off (`C901`, `PLR0912`, `PLR0915`); [PYR] cites them only for Google's 40-line guidance | **Tension**: [SK-CD] rejects shallow modules; set generous thresholds |
| CC4 few parameters | Tool exists, off (`max-params`) | Tool exists, off (`PLR0913`) | [SK-CD] agrees: "Can I simplify the parameters?" |
| CC5 no flag arguments | No | Tool exists, off (`FBT001`) | none |
| CC6 command-query separation | No | No | [SK-CD]: "Return results, don't produce side effects" |
| CC7 comments: why, not what; no commented-out code | No | Partly (Ruff `D` docstrings recommended in [PYR]; `ERA001` off) | none |
| CC8 automatic formatting | Covered (Prettier) | Covered (`ruff format`) | none |
| CC9 errors never swallowed | Covered (`no-empty`, type-checked configs, Google TS guide) | Covered (`E722`, `BLE001`, `S110` in the default set) | [SK-CD] counts "error modes" as part of the interface |
| CC10 absence in the type | Covered (`strict`, `noUncheckedIndexedAccess`) | Covered (`mypy --strict` / ty) | none |
| CC11 fast, independent tests in CI | Partly (CI gate, coverage) | Partly (`fail_under`, pytest `strict`) | [SK-CD]: "The interface is the test surface" |
| CC12 no dead code | Partly (`noUnusedLocals` commented out by default) | Covered (`F401` / `F841` defaults) | none |
| CA1 dependency rule | Covered as a tool, but no rule set is defined (dependency-cruiser / boundaries) | Covered as a tool, with an example `layers` contract (import-linter) | [SK-DEEP] ports and adapters by dependency category |
| CA2 no frameworks in the core | Partly (Next DAL + `server-only` only) | Covered (example `forbidden` contract for `requests` / `httpx`) | none |
| CA3 / S5 inner layer owns interfaces | No | No | [SK-CD]: "Accept dependencies, don't create them" |
| CA4 simple data crosses boundaries | Partly (Next DAL "minimal DTOs") | No | none |
| CA5 screaming structure | No (Next is "unopinionated"; Expo routes in `src/app`) | No | none |
| CA8 no cycles | Covered (dependency-cruiser `--init` default) | Partly (`acyclic_siblings` siblings only; `layers` implies it within the stack) | none |
| S1 SRP / one actor | No | No | [SK-CD] **locality** is the same idea, seen from the maintainer |
| S2 OCP / plugins | No | No | [SK-CD]: "Two adapters means a real [seam]" |
| S3 LSP | Partly (signature checks) | Partly (signature checks) | [SK-CD]: the interface includes "invariants ... error modes" |
| S4 ISP | No | No | **Tension**: [SK-CD] asks for *few* methods on a deep interface; ISP asks for interfaces sized per client. They agree on "small", but not on splitting a deep module into many role interfaces |
| D1 ubiquitous language in code | No | No | **Covered** by [SK-DM] (`CONTEXT.md`) |
| D2 / D3 bounded contexts, context map | Tool exists for isolation, no rule set | Tool exists (`independence`) | **Covered** by [SK-CTX] (`CONTEXT-MAP.md`); [SK-ADR] lists "Integration patterns between contexts" as ADR-worthy. [SK-CD] avoids the word "boundary" to keep it for bounded context |
| D4 isolated domain layer | Same as CA1 | Same as CA1 | none |
| D5-D11 tactical patterns | Partly (D6 `readonly`) | Partly (D6 frozen dataclass) | none |
| D12 anti-corruption layer | Tool exists, no rule set | Tool exists (`protected`), no rule set | [SK-DEEP] category 4 "True external": inject as a port |
| D13 core vs generic subdomain | No | No | none |
| H1-H4 ports, adapters, tests through ports | Partly (Next DAL resembles a driven port) | Partly (example hexagonal `layers` contract in [PYR] §7) | **Covered** by [SK-DEEP] (ports, in-memory adapters, "replace, don't layer" testing) |
| H5 / H6 few ports, only real seams | No | No | **Covered** by [SK-DEEP]: "One adapter means a hypothetical seam." Stricter than Clean Architecture's interface at every boundary |

**Reading the table:**
- The language standards cover CC8-CC12 well.
- They cover the dependency rule as *capability* only: the tools are named, but no rule set is shipped.
- They do not cover SOLID, DDD or the structural parts of Clean Code at all.
- The skills cover D1-D3 and H1-H6, and part of SRP, ISP and CC6.

---

## 4. Recommendation

**(synthesis throughout)**

**4.1 Put a separate language-agnostic section in the coding standards.** Keep it to about one page, as a shared `principles.md` in the kit that each project's standards file includes or links to. It should contain only the judgement rules, phrased so a reviewer agent can check a diff against them:

1. Names come from `CONTEXT.md`; no synonyms from its `_Avoid_` lists (D1, CC1).
2. A module answers to one actor; split code that changes for different reasons (S1).
3. Functions either return a result or change state, not both, outside thin orchestration code (CC6).
4. Comments explain *why* or a non-obvious constraint; public interfaces document invariants and error modes (CC7, S3).
5. New variants are added as new implementations at an existing seam, not as new branches in core code (S2).
6. Every implementation of a port honours the same contract, and shared contract tests run against both the real and the in-memory adapter (S3, H4).
7. The core owns its port interfaces and exchanges plain data across them (CA3, CA4, S5).
8. Add a port only where two adapters exist, production + test counting as two (H6; defer to [SK-DEEP]).
9. Value objects are immutable; aggregates are changed only through their root (D6, D7). This rule applies only in projects that adopt DDD tactically (see 4.3).
10. External APIs are reached only through one translating module (D12).
11. Tests exercise use cases through the driving port, without a server, real database or network (CA6, H4).

The section should **point to** `codebase-design` and `domain-modeling` instead of restating them, and state the stance on the contested points (§5).

**4.2 Move everything else into automated checks**, in the kit's shared lint presets:

| Check | TypeScript | Python |
|---|---|---|
| Size / complexity | ESLint `max-lines-per-function` ~60 (`skipBlankLines`, `skipComments`), `complexity` 10-15, `max-depth` 4, `max-params` 4 | Ruff `extend-select = ["C90", "PLR0912", "PLR0913", "PLR0915", "FBT001", "ERA001"]`, default thresholds |
| Errors / null / dead code | Already in [TSR]: type-checked configs, `strict`. Add `noUnusedLocals` / `noUnusedParameters` | Already in [PYR] |
| Dependency rule | One dependency-cruiser config per project kind (below) | One import-linter contract set per project kind (below) |
| Cycles | dependency-cruiser `no-circular` | import-linter `layers` + `acyclic_siblings` |

Treat the thresholds as "explain or split" signals, not targets (§5). Allow a per-line disable with a reason.

**4.3 Architecture guidance should be per project kind and recorded as an ADR**, not part of the general standards. Hexagonal suits code with real logic between several external systems. It suits thin UI-over-API code much less: Cockburn's own advice to keep only "two, three or four" ports ([HEX]) and Evans' "Do not try to apply sophisticated modeling" outside the core ([DDDR]) both argue for using it only where it pays.

| Project kind | Shape | Enforced rules |
|---|---|---|
| **CLI tool / library** (e.g. a Python CLI that calls external APIs) | The best fit for hexagonal. Layers: `cli` (driving adapter) → `application` (use cases) → `domain`; `adapters/` holds the driven ports' implementations (HTTP clients, filesystem). For a library, the public API is the driving port. DDD tactical patterns only if the domain has real invariants. | The import-linter `layers` + `forbidden` contracts already sketched in [PYR] §7; dependency-cruiser equivalent for TS |
| **Mobile app (Expo)** | Mostly UI plus a remote API. Full hexagonal is usually overkill. Keep `src/app` routes thin ([TSR] §5); use feature folders; keep pure-TS domain logic free of React Native imports; reach the backend through one API module (a light ACL, D12). | eslint-plugin-boundaries (editor feedback): `app` → `features` → `domain` / `lib`; `domain` may not import `react-native`, `expo-*` or the API client |
| **Web app (Next.js)** | Next's own Data Access Layer is the driven-side boundary, and Server Actions / route handlers are thin driving adapters ([TSR] §6). Add a separate `domain` / use-case layer only when business rules outgrow the DAL. | `server-only` in the DAL; dependency-cruiser: no database or `process.env` outside the DAL (Next's own audit item, [TSR] §6); `domain` imports nothing from `next` or the DAL |

---

## 5. Contested points

| Topic | Disagreement | Suggested stance |
|---|---|---|
| **Function size** | Ousterhout: Clean Code's advice "encourages programmers to create teeny-tiny methods that suffer from both shallow interfaces and entanglement". Martin: "if I must err, I'd rather err on the side of decomposition" ([APOSD]). qntm calls the "two to four lines" ideal hyperbole ([QNTM]). | Use generous lint ceilings (§4.2) and judge **depth of the interface** ([SK-CD]), not line count. Private helpers inside a deep module are fine. |
| **Comments** | Ousterhout: "Comments are crucially important and add enormous value". Martin: "I prefer long names to comments" ([APOSD]). | Names first. Comments are required for *why*, invariants and interface contracts, and banned for restating code. |
| **TDD** | Martin's three laws: write a failing test before any production code ([TDD]). Ousterhout: TDD "discourages good design and can easily lead to very bad code"; both agree unit tests are essential ([APOSD]). | Require tests through the interface for every change; recommend but don't mandate test-first. The reader's `tdd` skill can stay opt-in. |
| **Clean Code's examples** | qntm argues the book's own examples contradict its rules (hidden side effects through member variables) and are dated 2008-era Java ([QNTM]). Martin says he has folded some of Ousterhout's ideas into the second edition ([APOSD]). | Cite the principles, not the book's code. Don't hand the book to an agent as a style reference. |
| **Deep modules: definition** | Ousterhout measures depth as functionality hidden behind a simple interface ([APOSD]). [SK-CD] rejects "Depth as ratio of implementation-lines to interface-lines (Ousterhout)" and uses depth-as-leverage. | Follow the skill, since it is what the reader already uses. |
| **Interfaces everywhere vs real seams** | Clean Architecture puts an interface at every inward crossing ([CA]). [SK-DEEP]: "One adapter means a hypothetical seam ... A single-adapter seam is just indirection." | Interface only where a second adapter (often the test fake) exists. In-process pure code needs none ([SK-DEEP] category 1). |
| **ISP vs small deep interfaces** | ISP sizes interfaces per client ([SOLID20]); [SK-CD] asks for *few* methods per module interface. | Both say "small". Split a port per client only when clients really need disjoint subsets. |
| **DDD / hexagonal for small apps** | Evans limits deep modelling to the core domain and fences off the rest ([DDDR], *Core Domain*, *Big Ball of Mud*). Cockburn says the number of ports is "largely a matter of taste" ([HEX]). Frameworks like Next.js recommend their own layering instead ([TSR] §6). | Strategic DDD (glossary, contexts) always; tactical patterns and full hexagonal only where an ADR justifies them (§4.3). |

---

## 6. Sources

All accessed 2026-12-06.

**Primary**
- [CA]: Robert C. Martin, "The Clean Architecture", 2012-08-13. https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html
- [SRP]: Robert C. Martin, "The Single Responsibility Principle", 2014-05-08. https://blog.cleancoder.com/uncle-bob/2014/05/08/SingleReponsibilityPrinciple.html
- [OCP]: Robert C. Martin, "The Open Closed Principle", 2014-05-12. https://blog.cleancoder.com/uncle-bob/2014/05/12/TheOpenClosedPrinciple.html
- [SOLID20]: Robert C. Martin, "Solid Relevance", 2020-10-18. https://blog.cleancoder.com/uncle-bob/2020/10/18/Solid-Relevance.html
- [SCREAM]: Robert C. Martin, "Screaming Architecture", 2011-09-30. https://blog.cleancoder.com/uncle-bob/2011/09/30/Screaming-Architecture.html
- [TDD]: Robert C. Martin, "The Cycles of TDD", 2014-12-17. https://blog.cleancoder.com/uncle-bob/2014/12/17/TheCyclesOfTDD.html
- [DDDP]: Eric Evans, DDD Reference page. https://www.domainlanguage.com/ddd/reference/
- [DDDR]: Eric Evans, *Domain-Driven Design Reference* (PDF, file dated 2015-03, CC BY 4.0). https://www.domainlanguage.com/wp-content/uploads/2016/05/DDD_Reference_2015-03.pdf
- [HEX]: Alistair Cockburn, "Hexagonal Architecture" (2005-09-04, v0.9, HaT Technical Report 2005.02). https://alistair.cockburn.us/hexagonal-architecture/
- [APOSD]: John Ousterhout and Robert C. Martin, "A Philosophy of Software Design vs Clean Code" (their joint discussion). https://github.com/johnousterhout/aposd-vs-clean-code
- [APOSDB]: John Ousterhout, book page (2nd edition July 2021, with sections comparing it to Clean Code). https://web.stanford.edu/~ouster/cgi-bin/aposd.php

**Secondary / critique**
- [QNTM]: qntm, "It's probably time to stop recommending Clean Code", 2020-06-28. https://qntm.org/clean

**Tool documentation**
- [ESL-cx]: https://eslint.org/docs/latest/rules/complexity
- [ESL-mlpf]: https://eslint.org/docs/latest/rules/max-lines-per-function
- [ESL-mp]: https://eslint.org/docs/latest/rules/max-params
- [ESL-md]: https://eslint.org/docs/latest/rules/max-depth
- [TSE-nc]: https://typescript-eslint.io/rules/naming-convention/
- [RUFF-def]: https://docs.astral.sh/ruff/default-rules/
- [RUFF-set]: https://docs.astral.sh/ruff/settings/ (`lint.mccabe`, `lint.pylint` defaults)
- [RUFF-913]: https://docs.astral.sh/ruff/rules/too-many-arguments/
- [RUFF-901]: https://docs.astral.sh/ruff/rules/complex-structure/
- [RUFF-FBT]: https://docs.astral.sh/ruff/rules/boolean-type-hint-positional-argument/

**Local comparison inputs** (read, not modified)
- [TSR]: ./typescript-expo-nextjs-standards.md
- [PYR]: ./python-standards.md
- [SK-CD]: https://github.com/mattpocock/skills/blob/main/skills/engineering/codebase-design/SKILL.md
- [SK-DEEP]: https://github.com/mattpocock/skills/blob/main/skills/engineering/codebase-design/DEEPENING.md
- [SK-DM]: https://github.com/mattpocock/skills/blob/main/skills/engineering/domain-modeling/SKILL.md
- [SK-CTX]: https://github.com/mattpocock/skills/blob/main/skills/engineering/domain-modeling/GLOSSARY-FORMAT.md
- [SK-ADR]: https://github.com/mattpocock/skills/blob/main/skills/engineering/domain-modeling/ADR-FORMAT.md

**Could not reach:** http://butunclebob.com/ArticleS.UncleBob.PrinciplesOfOod (connection refused; the Web Archive copy could not be fetched). The original SOLID statements and the package principles (ADP and others) are therefore cited from the 2014/2020 blog posts or marked as book-only.

[CA]: https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html
[SRP]: https://blog.cleancoder.com/uncle-bob/2014/05/08/SingleReponsibilityPrinciple.html
[OCP]: https://blog.cleancoder.com/uncle-bob/2014/05/12/TheOpenClosedPrinciple.html
[SOLID20]: https://blog.cleancoder.com/uncle-bob/2020/10/18/Solid-Relevance.html
[SCREAM]: https://blog.cleancoder.com/uncle-bob/2011/09/30/Screaming-Architecture.html
[TDD]: https://blog.cleancoder.com/uncle-bob/2014/12/17/TheCyclesOfTDD.html
[DDDP]: https://www.domainlanguage.com/ddd/reference/
[DDDR]: https://www.domainlanguage.com/wp-content/uploads/2016/05/DDD_Reference_2015-03.pdf
[HEX]: https://alistair.cockburn.us/hexagonal-architecture/
[APOSD]: https://github.com/johnousterhout/aposd-vs-clean-code
[APOSDB]: https://web.stanford.edu/~ouster/cgi-bin/aposd.php
[QNTM]: https://qntm.org/clean
[ESL-cx]: https://eslint.org/docs/latest/rules/complexity
[ESL-mlpf]: https://eslint.org/docs/latest/rules/max-lines-per-function
[ESL-mp]: https://eslint.org/docs/latest/rules/max-params
[ESL-md]: https://eslint.org/docs/latest/rules/max-depth
[TSE-nc]: https://typescript-eslint.io/rules/naming-convention/
[RUFF-def]: https://docs.astral.sh/ruff/default-rules/
[RUFF-set]: https://docs.astral.sh/ruff/settings/
[RUFF-913]: https://docs.astral.sh/ruff/rules/too-many-arguments/
[RUFF-901]: https://docs.astral.sh/ruff/rules/complex-structure/
[RUFF-FBT]: https://docs.astral.sh/ruff/rules/boolean-type-hint-positional-argument/
[TSR]: ./typescript-expo-nextjs-standards.md
[PYR]: ./python-standards.md
[SK-CD]: https://github.com/mattpocock/skills/blob/main/skills/engineering/codebase-design/SKILL.md
[SK-DEEP]: https://github.com/mattpocock/skills/blob/main/skills/engineering/codebase-design/DEEPENING.md
[SK-DM]: https://github.com/mattpocock/skills/blob/main/skills/engineering/domain-modeling/SKILL.md
[SK-CTX]: https://github.com/mattpocock/skills/blob/main/skills/engineering/domain-modeling/GLOSSARY-FORMAT.md
[SK-ADR]: https://github.com/mattpocock/skills/blob/main/skills/engineering/domain-modeling/ADR-FORMAT.md
