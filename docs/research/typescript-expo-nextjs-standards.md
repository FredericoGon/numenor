# TypeScript code-quality standards: Node library, Expo, Next.js, monorepo

Researched 2026-12-03 from primary sources only (official docs, the tools' own repos and changelogs, and the npm registry metadata of each package). Every claim carries its source inline. Lines marked **(synthesis)** are my recommendation built from the sourced facts, not a statement any single source makes.

Versions as of 2026-12-03 (npm registry `latest` tags, `https://registry.npmjs.org/<pkg>/latest`): TypeScript 7.0.2, ESLint 10.16.0, typescript-eslint 8.74.0, Prettier 3.10.2, Biome 2.6.10, oxlint 1.96.0, Vitest 5.1.2, Jest 30.5.2, jest-expo 58.0.16, @testing-library/react-native 14.1.1, Expo 58.1.1, eslint-config-expo 58.0.4, Next.js 16.5.0, eslint-config-next 16.5.0, eslint-plugin-react-hooks 7.1.1, dependency-cruiser 18.9.0, eslint-plugin-boundaries 7.4.5, husky 9.1.7, lint-staged 17.6.3, gts 7.0.0, @playwright/test 1.65.2.

---

## Summary: recommended baseline per stack

**The main constraint across all stacks:** TypeScript 7 (the Go-native compiler) is the npm `latest`, but typescript-eslint 8.74 declares `typescript: >=4.8.4 <6.1.0` (https://typescript-eslint.io/users/dependency-versions/), and so does eslint-config-next 16.5.0 (npm registry). Native TS 7 support in typescript-eslint is still an open issue (https://github.com/typescript-eslint/typescript-eslint/issues/10940). Next.js documents a workaround: alias `typescript` to `@typescript/typescript6` and install TS 7 as `@typescript/native` (https://nextjs.org/docs/app/api-reference/config/eslint#with-typescript-7). Expo SDK 58's default template pins `typescript: ~6.0.3` (https://raw.githubusercontent.com/expo/expo/sdk-58/templates/expo-template-default/package.json). **(synthesis)** Standardize on TypeScript 6.0.x for now in every project, and adopt TS 7 for `tsc` only via the side-by-side alias once you want the speed.

| | Node CLI library | Expo / React Native app | Next.js app | Multi-package repo |
|---|---|---|---|---|
| Linter + config | ESLint 10 flat config + `typescript-eslint` `strictTypeChecked` + `stylisticTypeChecked` with `projectService` (https://typescript-eslint.io/users/configs/, https://typescript-eslint.io/getting-started/typed-linting/) | `npx expo lint` → `eslint-config-expo/flat` (https://docs.expo.dev/guides/using-eslint/). **(synthesis)** Add typescript-eslint type-checked configs on top. | `eslint-config-next/core-web-vitals` + `eslint-config-next/typescript`, run with `eslint .` (`next lint` removed in 16) (https://nextjs.org/docs/app/api-reference/config/eslint). **(synthesis)** Add typescript-eslint type-checked configs. | ESLint 10 flat config; ESLint 10 finds `eslint.config.*` relative to each linted file, which "helps monorepos" (https://eslint.org/blog/2026/02/eslint-v10.0.0-released/) |
| Formatter | Prettier 3 + `eslint-config-prettier` (https://prettier.io/docs/integrating-with-linters) | Prettier. Expo documents `eslint-plugin-prettier/recommended` (https://docs.expo.dev/guides/using-eslint/), but Prettier itself "generally" does not recommend that plugin (https://prettier.io/docs/integrating-with-linters). **(synthesis)** Use `eslint-config-prettier` and run `prettier --check` separately. | Prettier + `eslint-config-prettier/flat` (https://nextjs.org/docs/app/api-reference/config/eslint#with-prettier) | Prettier (already present) |
| tsconfig flags | The `tsc --init` set: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `isolatedModules`, `noUncheckedSideEffectImports`, `moduleDetection: force`, `skipLibCheck`, `module: nodenext` (https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-9.html). Add `erasableSyntaxOnly` if the code should run under Node's type stripping (https://nodejs.org/api/typescript.html). | `extends: "expo/tsconfig.base"` + `strict: true` (https://docs.expo.dev/guides/typescript/). **(synthesis)** Add `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. | create-next-app default tsconfig; run `tsc --noEmit` in CI (https://nextjs.org/docs/app/api-reference/config/typescript). **(synthesis)** Add the same extra flags. | A shared base tsconfig with the `tsc --init` flags, extended per package (synthesis) |
| Test runner | Vitest 5 (https://vitest.dev/guide/). Alternative: `node:test`, which is stable (https://nodejs.org/api/test.html). | Jest 30 + `jest-expo` preset + `@testing-library/react-native` (https://docs.expo.dev/develop/unit-testing/). E2E: Maestro on EAS Workflows (https://docs.expo.dev/eas/workflows/examples/e2e-tests/). | Vitest or Jest for units; Playwright or Cypress for E2E (https://nextjs.org/docs/app/guides/testing) | Vitest `projects` (https://vitest.dev/config/) |
| Architecture rules | dependency-cruiser (https://github.com/sverweij/dependency-cruiser) | dependency-cruiser or eslint-plugin-boundaries (https://www.jsboundaries.dev/) | Same, plus Next's Data Access Layer with `server-only` (https://nextjs.org/docs/app/guides/data-security) | dependency-cruiser across packages |
| Hooks / CI | husky + lint-staged (https://typicode.github.io/husky/get-started.html, https://github.com/lint-staged/lint-staged). In CI: `tsc --noEmit`, `eslint .`, `prettier --check .`, tests (synthesis, building on https://typescript-eslint.io/getting-started/typed-linting/ and https://prettier.io/docs/integrating-with-linters). | Same, plus EAS Workflows for builds and Maestro (https://docs.expo.dev/eas/workflows/introduction/) | Same, plus caching of `.next/cache` (https://nextjs.org/docs/app/guides/ci-build-caching) | Same |

---

## Java to TypeScript mapping

| Java tool / practice | TypeScript equivalent | Source |
|---|---|---|
| Google Java Style Guide | Google TypeScript Style Guide | https://google.github.io/styleguide/tsguide.html |
| google-java-format / Spotless (auto-format) | Prettier, which is opinionated and has a frozen option set. Alternatives: Biome's formatter (97% Prettier-compatible) and oxfmt (~99% of its conformance suite matches Prettier). | https://prettier.io/docs/option-philosophy, https://biomejs.dev/formatter/differences-with-prettier/, https://oxc.rs/docs/guide/usage/formatter.html |
| Checkstyle (style and convention rules) | ESLint + typescript-eslint `stylistic` / `stylistic-type-checked`. typescript-eslint deprecated its formatting rules in favour of a formatter. | https://typescript-eslint.io/users/configs/, https://typescript-eslint.io/blog (post "Deprecating Formatting Rules", 2023-12-25) |
| SpotBugs / Error Prone (bug patterns) | typescript-eslint `recommended-type-checked` / `strict-type-checked` (typed linting, "strongly recommend[ed]"); `eslint-plugin-react-hooks` for React correctness | https://typescript-eslint.io/getting-started/typed-linting/, https://react.dev/reference/rules |
| `javac` strictness (`-Xlint`, `-Werror`) | `tsconfig` `strict` (default `true` since TS 6.0), plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and friends; `tsc --noEmit` as a CI gate | https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/, https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-9.html, https://nextjs.org/docs/app/api-reference/config/typescript |
| ArchUnit (layer and dependency rules) | dependency-cruiser (`forbidden` / `allowed` / `required` rules over a dependency graph); eslint-plugin-boundaries (element types + `boundaries/dependencies`); ESLint core `no-restricted-imports` | https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md, https://www.jsboundaries.dev/, https://eslint.org/docs/latest/rules/no-restricted-imports |
| JUnit 5 | Vitest 5, Jest 30, `node:test` | https://vitest.dev/guide/, https://docs.expo.dev/develop/unit-testing/ (Jest; version from npm registry), https://nodejs.org/api/test.html |
| JaCoCo | Vitest coverage; Jest `collectCoverage` (documented by Expo) | https://vitest.dev/config/, https://docs.expo.dev/develop/unit-testing/ |
| Selenium / browser E2E | Playwright, Cypress (Next.js); Maestro on EAS (Expo) | https://nextjs.org/docs/app/guides/testing, https://docs.expo.dev/eas/workflows/examples/e2e-tests/ |
| Git hooks, Maven enforcer | husky + lint-staged; `engines` in `package.json` | https://typicode.github.io/husky/get-started.html, https://github.com/lint-staged/lint-staged |
| Hexagonal "adapters must not leak into domain" | Next.js Data Access Layer: server-only, does authorization checks, returns minimal DTOs; `import 'server-only'` makes misuse a build error | https://nextjs.org/docs/app/guides/data-security |

---

## 1. TypeScript (all stacks)

**Current versions**
- TypeScript 7.0 (the "10x faster native port") was announced on 2026-07-08 (https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/). 7.0.2 is the GitHub "Latest" release, from 2026-08-20 (https://github.com/microsoft/typescript/releases).
- TypeScript 7.1 Beta followed on 2026-10-20 (https://devblogs.microsoft.com/typescript/).
- TypeScript 6.0 shipped on 2026-03-23 (6.0.3 on 2026-04-16) and was intended to be "the last release based on the current JavaScript codebase" (https://devblogs.microsoft.com/typescript/).

**TypeScript 7 / native compiler status**
- Install it with `npm install -D typescript`, which gives the `tsc` executable (https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/).
- 7.0 "does not ship with an API", so tools that need the compiler API, such as typescript-eslint, should keep TypeScript 6.0 alongside it. `@typescript/typescript6` provides a `tsc6` executable and re-exports the 6.0 API (same source).
- 7.0 also does not yet support language-service plugins or embedded languages (Vue, Svelte, Astro and others) (same source).
- 7.1 Beta ships a programmatic API split into entry points (`typescript/sync`, `typescript/async`, `typescript/fs`, `typescript/ast`) (https://devblogs.microsoft.com/typescript/announcing-typescript-7-1-beta/).

**TS 6.0 default changes, kept in 7.0** (https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/)
- New defaults: `strict: true`, `module: esnext`, `target` = latest ES (`es2025`), `types: []`, `rootDir` = the tsconfig's directory, and `noUncheckedSideEffectImports: true`.
- Deprecated in 6.0: `target: es5`, `moduleResolution: node` (node10), `baseUrl`, `outFile`, and AMD/UMD/System modules. These are hard errors in 7.0 (https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/).

**Officially recommended strictness**
- The strongest official signal is the `tsc --init` output introduced in TS 5.9 (https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-9.html):
  - Under "Stricter Typechecking Options": `noUncheckedIndexedAccess: true` and `exactOptionalPropertyTypes: true`.
  - Under "Recommended Options": `strict`, `verbatimModuleSyntax`, `isolatedModules`, `noUncheckedSideEffectImports`, `moduleDetection: "force"` and `skipLibCheck`.
  - Commented out, not enabled: `noImplicitReturns`, `noImplicitOverride`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch` and `noPropertyAccessFromIndexSignature`.
- What the TSConfig reference says about each flag (https://www.typescriptlang.org/tsconfig/):
  - `strict` turns on the whole strict family. It is tagged "Recommended", with "Default: true".
  - `noUncheckedIndexedAccess` adds `undefined` to index-signature access. It has no "Recommended" tag.
  - `exactOptionalPropertyTypes` forbids assigning `undefined` to an optional property unless the type includes it. It is tagged "Recommended".
  - `verbatimModuleSyntax` keeps untyped imports and drops `type` imports ("what you see is what you get"). It replaces `importsNotUsedAsValues` and `preserveValueImports`.
  - `isolatedModules` warns about code that single-file transpilers cannot handle. It defaults to `true` when `verbatimModuleSyntax` is set.
  - `erasableSyntaxOnly` errors on enums, runtime namespaces, parameter properties, `import =` and angle-bracket assertions. It supports running TypeScript directly in Node.
  - `skipLibCheck` is tagged "Recommended".
- Node's own recommended tsconfig for type stripping is `target: esnext`, `module: nodenext`, `rewriteRelativeImportExtensions`, `erasableSyntaxOnly` and `verbatimModuleSyntax` (https://nodejs.org/api/typescript.html).

**Node.js LTS** (https://github.com/nodejs/Release, https://nodejs.org/en/about/previous-releases)
- v26 "Lithium" is Active LTS from 2026-10-28, with end of life 2029-04-30. The latest release is v26.14.0.
- v24 "Krypton" and v22 "Jod" are Maintenance LTS, with end of life 2028-04-30 and 2027-04-30.
- From v27 onward, releases are annual and every line becomes LTS, with no Maintenance phase. v27 is in Alpha.
- Type stripping (running `.ts` files directly) is Stable as of v25.2.0 and v24.12.0. It does not type-check, ignores `tsconfig.json`, and does not support `.tsx`, enums, or `paths` aliases (https://nodejs.org/api/typescript.html).

## 2. Linting

**ESLint**
- ESLint is on v10. v10.0.0 shipped on 2026-02-06 and the latest is v10.16.0 (https://github.com/eslint/eslint/releases).
- v10 changes (https://eslint.org/blog/2026/02/eslint-v10.0.0-released/):
  - The eslintrc config system was "completely removed". `.eslintrc.*` and `.eslintignore` are no longer read, and `/* eslint-env */` comments are now errors.
  - Node `^20.19.0 || ^22.13.0 || >=24` is required.
  - Config lookup now starts from each linted file's directory.
- Config files can be `eslint.config.{js,mjs,cjs,ts,mts,cts}`. TypeScript config files need `jiti` 2.2+ on Node (https://eslint.org/docs/latest/use/configure/configuration-files).
- `defineConfig` and `globalIgnores` come from `eslint/config`. `extends` is available inside flat config objects (same source).

**typescript-eslint** (v8.74.0)
- Install with `npm install --save-dev eslint @eslint/js typescript typescript-eslint`. The config is `eslint.config.mjs`, using `defineConfig({ files, extends: [js.configs.recommended, tseslint.configs.recommended] })` (https://typescript-eslint.io/getting-started/).
- Typed linting adds `tseslint.configs.recommendedTypeChecked` and `parserOptions: { projectService: true }`. The docs "strongly recommend" type-aware linting and note that it costs a full TypeScript program build (https://typescript-eslint.io/getting-started/typed-linting/).
- Shared configs (https://typescript-eslint.io/users/configs/):
  - `recommended`, `recommended-type-checked` and `recommended-type-checked-only`.
  - `strict` and `strict-type-checked`. These are "not considered 'stable' under semver", and recommended "only if a nontrivial percentage of its developers are highly proficient in TypeScript".
  - `stylistic` and `stylistic-type-checked`.
  - `all` (discouraged), `base`, `disable-type-checked` (for JS files) and `eslint-recommended`.
- Suggested starting point: `recommended(-type-checked)` + `stylistic(-type-checked)`, with the strict variants for proficient teams (same source).
- Supported versions: ESLint `^8.57 || ^9 || ^10`; TypeScript `>=4.8.4 <6.1.0`, which excludes TS 7 (https://typescript-eslint.io/users/dependency-versions/).
- TS 7 support is tracked in issue #10940, still open. On 2026-09-29 a maintainer said PR #12803 was "looking more and more stable" and did not expect a big speed gain at first (https://github.com/typescript-eslint/typescript-eslint/issues/10940).

**Biome** (v2.6, latest 2.6.10)
- Biome describes itself as one toolchain that formats and lints, with "880 rules" drawn from ESLint, typescript-eslint and others, and a formatter "97% compatible with Prettier" (https://biomejs.dev/).
- The migration guide converts ESLint and Prettier configs with `biome migrate eslint` and `biome migrate prettier`. Its closing advice is to "remove ESLint, Prettier, Stylelint, and their plugins", so it effectively presents Biome as a replacement (https://biomejs.dev/guides/migrate-eslint-prettier/).
- Type-aware rules live in the `project` and `types` domains. They scan the whole project and use Biome's own "inference engine", which slows linting (https://biomejs.dev/linter/, https://biomejs.dev/linter/domains/).
- Domains include Next, React and ReactNative, and turn on automatically from `package.json` dependencies (https://biomejs.dev/linter/domains/).
- Nursery rules are outside semver (https://biomejs.dev/linter/).
- JS plugins are in "Developer preview" (v2.6, 2026-10-15). GritQL plugins exist (https://biomejs.dev/blog/).
- create-next-app offers Biome as a linter choice alongside ESLint (https://nextjs.org/docs/app/api-reference/cli/create-next-app).

**oxlint** (v1.96.0, released 2026-11-30)
- Its docs recommend "Replace ESLint (recommended for most projects)". For very large repos they suggest migrating incrementally alongside ESLint, using `eslint-plugin-oxlint` to turn off the rules both tools cover (https://oxc.rs/docs/guide/usage/linter.html).
- It has 885+ built-in rules (same source).
- JS plugins for ESLint-plugin compatibility are "alpha" (same source).
- Type-aware linting runs on `tsgolint` (built on TypeScript 7.0) or `tsrs` (a Rust port based on 7.1), and does not need TypeScript installed (https://oxc.rs/docs/guide/usage/linter/type-aware.html).
- The type-aware docs list stability caveats but no alpha or beta label: "Rule coverage is incomplete (but very close)" and very large codebases may hit high memory use (same source).
- Release dates are from https://github.com/oxc-project/oxc/releases.

## 3. Formatting

**Prettier** (3.10.2, released 2026-12-03, per https://github.com/prettier/prettier/releases)
- Option philosophy: "we won't add more of them"; the option set is "frozen"; "Option requests aren't accepted anymore" (https://prettier.io/docs/option-philosophy).
- With ESLint, use `eslint-config-prettier` to turn off conflicting rules (https://prettier.io/docs/integrating-with-linters).
- Plugins that run Prettier as a lint rule, such as `eslint-plugin-prettier`, are "generally not recommended": they flood the editor with squiggles and are slower. `prettier-eslint` is slower still. Run `prettier --check .` instead (same source).

**Biome formatter**
- Biome calls it a drop-in replacement that matches Prettier's output in 97% of cases (https://biomejs.dev/formatter/differences-with-prettier/).
- Documented intentional differences (same source):
  - Biome indents with tabs by default.
  - It unquotes more property names.
  - It handles parentheses around assignments in computed keys, and around non-null assertions, differently.
  - It adds trailing commas in `.tsx` type parameters only when needed.
  - It refuses to format code with syntax errors.

**oxfmt** (0.81.0)
- About 99% of files in its conformance suite match Prettier's output, and its known divergences are listed in its docs (https://oxc.rs/docs/guide/usage/formatter.html).
- The page gives no stability label. The version comes from https://github.com/oxc-project/oxc/releases.

## 4. Style guides

**Google TypeScript Style Guide** (https://google.github.io/styleguide/tsguide.html; the page shows no version or date)
- Naming:
  - `UpperCamelCase` for types, `lowerCamelCase` for values, `CONSTANT_CASE` for global constants.
  - No `I` prefix on interfaces, no `_` prefix on private members.
  - Acronyms are treated as words (`loadHttpUrl`).
- Modules:
  - Named exports only ("Do not use default exports").
  - No `namespace`, no `export let`, no static-only container classes.
  - `import type` for type-only imports.
- Classes:
  - No `public` modifier except for parameter properties.
  - The `private` keyword instead of `#private`.
  - `readonly` when a property is not reassigned.
- Types:
  - Prefer `interface` over type-literal aliases.
  - Avoid `any`; use `unknown` or narrow with a type guard.
  - Prefer runtime checks over `as` and `!`.
  - Use plain `enum`; `const enum` is not allowed.
- Control flow:
  - `===` everywhere except `== null`.
  - Throw only `Error` subclasses, created with `new`.
  - No empty `catch` blocks.
  - Treat a function of about 40 lines as a signal to consider splitting it.
- Toolchain:
  - All files must pass type checking.
  - "Do not use `@ts-ignore`", nor `@ts-expect-error` or `@ts-nocheck` (the latter tolerated only in tests).
  - Conformance checks (tsetse, tsec) apply.
  - Code is autoformatted, and rules that can be automated are preferred.

**gts** (Google's tool, https://github.com/google/gts)
- What it is: "Google's TypeScript style guide, and the configuration for our formatter, linter, and automatic code fixer". It uses ESLint to enforce the style and Prettier to format, and `npx gts init` adds an opinionated tsconfig. It is "not an official Google product" (https://github.com/google/gts).
- Latest release: v7.0.0, published 2025-12-15. Its breaking change was "eslint use new config format" (https://github.com/google/gts/releases, npm registry).
- Dependencies: `eslint ^9.37.0`, `typescript-eslint ^8.46.1`, `prettier ^3.6.2`. It has no ESLint 10 support listed (https://raw.githubusercontent.com/google/gts/main/package.json).
- Last commit: 2026-01-16 (https://github.com/google/gts/commits/main).
- `tsconfig-google.json` sets `strict` and `noImplicitReturns`, plus `module: "commonjs"` and `target: ES2022` (https://raw.githubusercontent.com/google/gts/main/tsconfig-google.json).
- **(synthesis)** gts is maintained but slow-moving, about a year without a release, and lags ESLint 10 and TS 6 defaults. Use the style guide as the written standard and reproduce its rules in your own ESLint config rather than depending on gts.

**React's first-party rules**
- The Rules of React (https://react.dev/reference/rules):
  - Components and Hooks must be pure (idempotent, no side effects in render, props, state and Hook values are immutable).
  - React calls components and Hooks; you never call them directly.
  - Rules of Hooks: call them only at the top level and only from React functions.
- React recommends Strict Mode plus `eslint-plugin-react-hooks` (same source).
- React Compiler 1.0 is stable (2025-10-07). Its compiler-powered lint rules ship in `eslint-plugin-react-hooks`, which replaces `eslint-plugin-react-compiler`. Flat config: `reactHooks.configs.flat.recommended` (https://react.dev/blog/2025/10/07/react-compiler-1, https://github.com/facebook/react/blob/main/packages/eslint-plugin-react-hooks/README.md).
- The `recommended` preset includes `rules-of-hooks`, `exhaustive-deps` and compiler diagnostics (`purity`, `refs`, `immutability`, `set-state-in-render` and others). These work "even if your app hasn't adopted the compiler yet" (https://react.dev/reference/eslint-plugin-react-hooks).
- The latest React is 19.3, released 2026-09-09 (https://react.dev/versions).

## 5. Expo / React Native

**Current SDK**
- SDK 58, released 2026-10-15 (https://expo.dev/changelog).
- The SDK 58 template uses `react 19.3.0`, `react-native 0.88.1` and `typescript ~6.0.3`, with `"lint": "expo lint"` as its lint script (https://raw.githubusercontent.com/expo/expo/sdk-58/templates/expo-template-default/package.json).
- Expo SDK 54+ enables React Compiler by default (https://react.dev/blog/2025/10/07/react-compiler-1).

**Linting** (https://docs.expo.dev/guides/using-eslint/)
- `npx expo lint` installs ESLint and creates `eslint.config.js` extending `eslint-config-expo`. Later runs lint the project.
- Flat config has been the default since SDK 53: `defineConfig([expoConfig, globalIgnores(['dist/*'])])` with `require('eslint-config-expo/flat')`.
- `eslint-config-expo` is a "minimal config that supports JSX and TypeScript, platform-specific global variables, and file extensions" (https://github.com/expo/expo/tree/main/packages/eslint-config-expo).
- v58.0.4 depends on `@typescript-eslint/*` ^8.59, `eslint-plugin-react`, `eslint-plugin-react-hooks` ^7, `eslint-plugin-import` and `eslint-plugin-expo` (https://raw.githubusercontent.com/expo/expo/sdk-58/packages/eslint-config-expo/package.json).

**Prettier** (https://docs.expo.dev/guides/using-eslint/)
- Expo's documented setup installs `prettier`, `eslint-config-prettier` and `eslint-plugin-prettier`, and adds `eslint-plugin-prettier/recommended` to the config. Mismatches then surface as lint errors.
- This conflicts with Prettier's own advice in section 3.

**TypeScript** (https://docs.expo.dev/guides/typescript/)
- `tsconfig.json` should extend `expo/tsconfig.base`; generate it with `npx expo customize tsconfig.json`.
- Strict mode is opt-in: `"strict": true`.
- Path aliases (`@/*`) are supported automatically.
- Type-check by running `tsc`.
- `expo/tsconfig.base` sets `module: preserve`, `moduleResolution: bundler`, `customConditions: ["react-native"]`, `jsx: react-jsx`, `noEmit`, `skipLibCheck` and `target: ESNext`. It does **not** set `strict` (https://raw.githubusercontent.com/expo/expo/main/packages/expo/tsconfig.base.json).
- Typed routes are "currently in beta and ... not enabled by default". Turn them on with `experiments.typedRoutes: true`; Expo generates `expo-env.d.ts`, which is gitignored and must not be edited (https://docs.expo.dev/router/reference/typed-routes/).

**Testing** (https://docs.expo.dev/develop/unit-testing/)
- Install with `npx expo install jest-expo jest @types/jest --dev` and set `"jest": { "preset": "jest-expo" }`. SDK 58 `jest-expo` requires Jest 30.
- Use `@testing-library/react-native`. `react-test-renderer` is deprecated because it "does not support React 19 and above".
- Put tests in `__tests__` directories, not in `app/`. The page also gives coverage configuration.
- RNTL 14.1.1 requires React 19+, RN 0.78+ and the `test-renderer` package as a peer (npm registry).
- Expo Router tests use `renderRouter` from `expo-router/testing-library` and need RNTL 14+ (SDK 57 works only with v13). Test files must not live in the `app` directory (https://docs.expo.dev/router/reference/testing/).
- For UI testing, the unit-testing page recommends E2E with Maestro over snapshots (https://docs.expo.dev/develop/unit-testing/).
- E2E:
  - EAS Workflows has a `type: maestro` job with `flow_path` pointing at `.maestro/*.yml` (https://docs.expo.dev/eas/workflows/examples/e2e-tests/).
  - The separate "E2E tests" guide (modified 2026-12-03) now documents a framework called **e2e** (`npx e2e init`, packages `e2e` and `@e2e-dev/mobile`). It mentions Maestro and Detox only as migration sources (https://docs.expo.dev/guides/using-e2e/). See Open questions.

**Expo Router structure** (https://docs.expo.dev/router/basics/core-concepts/, https://docs.expo.dev/router/reference/src-directory/)
- Routes are only the files in `src/app`, which "is exclusively for defining your app's routes".
- Every project needs `src/app/_layout.tsx`.
- Components, hooks, utilities and so on go in directories such as `src/components`, `src/hooks` and `src/constants`.
- Templates from SDK 55 onward already use `src/app`. If both `app` and `src/app` exist, `src/app` wins.
- Config files (`app.json`, `app.config.ts`, `package.json`, `metro.config.js`, `tsconfig.json`) and `public/` stay at the project root.

## 6. Next.js

**Current version**
- 16.5.0, released 2026-12-02 (https://nextjs.org/blog, npm registry).
- Next 16 (2025-10-21) set Node 20.9+ and TypeScript 5.1+ as minimums (https://nextjs.org/blog/next-16).

**Linting** (https://nextjs.org/docs/app/api-reference/config/eslint, lastUpdated 2026-11-06)
- `next lint` was removed in Next 16, and `next build` no longer lints. The `eslint` option in `next.config` is gone. There is a codemod: `npx @next/codemod@canary next-lint-to-eslint-cli .`. The Next 16 notes say to "Use Biome or ESLint directly" (https://nextjs.org/blog/next-16).
- Setup: `npm i -D eslint eslint-config-next`, an `eslint.config.mjs` with `defineConfig([...nextVitals, ...nextTs, globalIgnores([...])])`, then run `npx eslint .`.
- Configs:
  - `eslint-config-next` bundles the `recommended` sets of `eslint-plugin-react`, `eslint-plugin-react-hooks` and `@next/eslint-plugin-next`.
  - `/core-web-vitals` upgrades the rules that affect Core Web Vitals to errors and is "Recommended for most projects".
  - `/typescript` adds typescript-eslint `recommended`. This is not type-checked.
- ESLint 10 is supported since eslint-config-next 16.4.0. Some bundled plugins don't list ESLint 10 as a peer yet.
- With TypeScript 7, `eslint-config-next` still needs the TS 6 API; the docs give the alias workaround (see Summary).
- Prettier: use `eslint-config-prettier/flat`.
- lint-staged: the docs give an example `.lintstagedrc.js` that runs `eslint --fix` on staged files.

**TypeScript** (https://nextjs.org/docs/app/api-reference/config/typescript, lastUpdated 2026-12-01)
- `next build` fails on type errors; `ignoreBuildErrors` is "dangerous". The docs suggest `tsc --noEmit` for CI.
- `next build` uses the project-local `tsc` CLI by default, so TS 7 works for builds.
- Generated types:
  - `next-env.d.ts` is generated; gitignore it and don't edit it.
  - `next typegen` generates global helpers: `PageProps`, `LayoutProps` and `RouteContext`.
- Typed links: set `typedRoutes: true` (no longer under `experimental`).
- `experimental.typedEnv` gives IntelliSense for environment variables.
- The docs show a separate `tsconfigPath` for builds as a migration aid.

**Project structure** (https://nextjs.org/docs/app/getting-started/project-structure, lastUpdated 2026-07-21)
- Next.js is "unopinionated" about organization.
- Files inside `app/` are safely colocatable; only `page` and `route` files make a route public.
- `_folder` makes a private folder that opts out of routing. `(group)` makes a route group that doesn't affect URLs.
- `src/` is optional.
- Three documented strategies: keep project files outside `app`; keep them in top-level folders inside `app`; or split them by feature or route. "Choose a strategy ... and be consistent".
- create-next-app defaults: TypeScript, ESLint, Tailwind, no `src/`, Cache Components on, and an `AGENTS.md` (https://nextjs.org/docs/app/api-reference/cli/create-next-app).

**Where data access and business logic live** (https://nextjs.org/docs/app/guides/data-security, lastUpdated 2026-11-11)
- Three approaches: external HTTP APIs (existing large orgs), a **Data Access Layer** (recommended for new projects), and component-level queries (prototypes only). "Choose one ... avoid mixing them."
- The DAL "should: only run on the server; perform authorization checks; return safe, minimal Data Transfer Objects". Only the DAL should read `process.env`.
- `import 'server-only'` turns client imports of a module into a build error.
- Server Actions:
  - They are reachable by direct POST, so re-check authentication and authorization (including resource ownership, to prevent IDOR) inside every action.
  - Validate their inputs.
  - Return minimal data.
  - Keep `"use server"` actions thin and delegate to a `server-only` DAL.
- React Taint APIs (`experimental.taint`) are an extra layer on top.
- The audit checklist verifies that "database packages and environment variables are not imported outside the Data Access Layer". This is an architecture rule you can enforce with dependency-cruiser or eslint-plugin-boundaries.

**Testing** (https://nextjs.org/docs/app/guides/testing, lastUpdated 2026-02-03)
- Guides exist for Vitest, Jest, Playwright and Cypress.
- For `async` Server Components the docs recommend E2E over unit tests, because some tools, Vitest included, don't support them (https://nextjs.org/docs/app/guides/testing/vitest).
- The Vitest guide (lastUpdated 2026-11-17) uses `vitest @vitejs/plugin-react jsdom @testing-library/react @testing-library/dom vite-tsconfig-paths @types/node@24` and `environment: 'jsdom'`. It notes that Vitest 5 needs Node 24.15+ in the 24 line.
- `next` declares `@playwright/test ^1.51.1` as an optional peer (npm registry).

## 7. Testing for Node libraries

**Vitest** (5.1.2)
- Requires Vite >= 6.4.0 and Node >= 22.12.0 (https://vitest.dev/guide/).
- Config: `vitest.config.ts` with `defineConfig` from `vitest/config` and options under `test` (https://vitest.dev/config/).
- Vitest 5.0 (2026-09-03) changed several defaults (https://vitest.dev/blog/vitest-5):
  - `clearMocks` now defaults to `true`.
  - Unawaited `resolves`/`rejects` now fail the test.
  - Inline projects inherit the root config.
  - `bench` became a test-context fixture.
  - Browser Mode locators became strict.
- Vitest 5.1 was announced 2026-11-02 (https://vitest.dev/blog/).

**Node's built-in test runner** (`node:test`, v26.14.0 docs: https://nodejs.org/api/test.html)
- Stable since v20; snapshot testing stable since v23.4; watch mode stable since v26.14.0.
- Code coverage is still "Experimental".
- By default it finds `**/*.test.{cts,mts,ts}` via type stripping.
- **(synthesis)** Viable for a zero-dependency library. Vitest is the safer default because it has stable coverage, mocks with types, and a projects/monorepo story.

## 8. Architecture enforcement (the ArchUnit equivalent)

**dependency-cruiser** (18.9.0, released 2026-11-22)
- It validates and visualizes JS/TS dependencies against your rules (https://github.com/sverweij/dependency-cruiser).
- Setup:
  - `npx dependency-cruiser --init` creates `.dependency-cruiser.js` with defaults for circular dependencies, orphans, undeclared dependencies, and production code using dev dependencies.
  - Run it with `npx depcruise src` (the README shows `npx dependency-cruiser src`).
  - It can output graphs through GraphViz.
- Rule types (https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md):
  - `forbidden`, `allowed` (anything else is flagged `not-in-allowed`) and `required` (e.g. "every controller must depend on base").
  - Properties include `path`, `pathNot`, `dependencyTypes`, `circular`, `orphan` and `reachable`.
  - Example layer rule: `{ name: "no-ui-to-db", from: { path: "^src/ui/" }, to: { path: "^src/db/" } }`.
- Maintenance: releases come frequently (v18.7.1 through v18.9.0 in November 2026) and the project checks itself with its own rules (https://github.com/sverweij/dependency-cruiser/releases). Requires Node `^22 || ^24 || >=26` (npm registry).

**eslint-plugin-boundaries** (7.4.5, released 2026-11-25)
- "Lint your architecture, not just your syntax." You define element types by path pattern, then write `boundaries/dependencies` policies with `default: "disallow"` and `from`/`to`/`allow` entries (https://www.jsboundaries.dev/).
- Related rules: `no-unknown-files`, `no-unknown-dependencies` and `no-ignored-dependencies` (same source).
- Works with ESLint 9. The page did not state flat-config or ESLint 10 support explicitly; its npm peer is `eslint >=6` (npm registry).
- Violations appear in the editor, which dependency-cruiser does not offer.

**ESLint core `no-restricted-imports`** (https://eslint.org/docs/latest/rules/no-restricted-imports)
- Options: `paths` and `patterns` (gitignore-style `group` or `regex`), with `importNames`, `allowImportNames`, `allowTypeImports` and a custom `message`.
- To scope it per layer, use flat config `files` globs (https://eslint.org/docs/latest/use/configure/configuration-files).
- **(synthesis)** Fine for a few simple layer rules, such as "domain/ may not import infrastructure/". Not a graph-level tool: no cycle or reachability checks.

**Next.js first-party:** `server-only` and `client-only` marker imports enforce the server/client boundary at build time (https://nextjs.org/docs/app/guides/data-security).

## 9. Git hooks / CI

**husky**
- `npm install --save-dev husky`, then `npx husky init`. Init creates `.husky/pre-commit` and adds a `prepare` script (https://typicode.github.io/husky/get-started.html).
- The latest release, 9.1.7, is from 2024-11-18 (https://github.com/typicode/husky/releases, npm registry). See Open questions on maintenance.

**lint-staged** (17.6.3, 2026-11-28; Node >= 22.22.1 per the npm registry)
- `.husky/pre-commit` contains `npx lint-staged`. Example config: `{ "*.js": ["eslint --fix", "prettier --write"] }`; array entries run in order (https://github.com/lint-staged/lint-staged).
- Don't pass staged files to `tsc`, because that can make it ignore `tsconfig.json`. Use a function form instead: `() => 'tsc --noEmit'` (same source).

**What each stack's docs say to run in CI**
- typescript-eslint: typed linting is usually run "before a push or in CI" (https://typescript-eslint.io/getting-started/typed-linting/).
- Prettier: run `prettier --check .` (https://prettier.io/docs/integrating-with-linters).
- Next.js:
  - Run `tsc --noEmit` before deploying (https://nextjs.org/docs/app/api-reference/config/typescript).
  - `next build` type-checks but no longer lints, so add `eslint .` to CI yourself (https://nextjs.org/blog/next-16).
  - Cache `.next/cache` (https://nextjs.org/docs/app/guides/ci-build-caching).
- Expo:
  - EAS Workflows custom jobs "run any command you need". There is a pre-packaged Maestro job and fingerprint-based build skipping (https://docs.expo.dev/eas/workflows/introduction/).
  - The ESLint page does not cover CI (https://docs.expo.dev/guides/using-eslint/).

---

## Changed recently / watch out

- **TypeScript 7 (Go) is `latest` on npm, but the lint ecosystem can't use it yet.**
  - typescript-eslint and eslint-config-next both peer `typescript <6.1.0`, and installing TS 7 as `typescript` "causes ESLint configuration loading to fail" (https://nextjs.org/docs/app/api-reference/config/eslint#with-typescript-7).
  - `npm i -D typescript` now installs 7.x, so pin `typescript@~6.0` deliberately or use the alias setup.
- **TS 6.0 changed defaults.** `strict` is now on by default, `types` defaults to `[]` (you must list `"node"`), `module` defaults to `esnext`, and `baseUrl` is deprecated (https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/).
  - Expo's docs still show `baseUrl` in the path-alias example (https://docs.expo.dev/guides/typescript/). It is a hard error in 7.0.
  - The tsconfig reference page still lists `amd`/`umd` among the `module` values and older defaults for `module`, so it appears not fully updated for 6.0 (https://www.typescriptlang.org/tsconfig/). Trust the release notes.
- **ESLint 10 removed eslintrc completely** (2026-02-06). Any `.eslintrc.*` or `.eslintignore` is silently ignored (https://eslint.org/blog/2026/02/eslint-v10.0.0-released/).
  - Expo's troubleshooting section still shows `.eslintignore` (https://docs.expo.dev/guides/using-eslint/).
  - gts still pins ESLint 9 (https://raw.githubusercontent.com/google/gts/main/package.json).
- **`next lint` is gone (Next 16)**, and `next build` no longer lints (https://nextjs.org/blog/next-16). `typedRoutes` is now a top-level option (https://nextjs.org/docs/app/api-reference/config/typescript).
- **React Compiler lint rules merged into `eslint-plugin-react-hooks` v7.** Remove `eslint-plugin-react-compiler` (https://react.dev/blog/2025/10/07/react-compiler-1).
- **Expo SDK 58:** `jest-expo` requires Jest 30; `react-test-renderer` is deprecated; RNTL 14 is needed for Router tests (https://docs.expo.dev/develop/unit-testing/, https://docs.expo.dev/router/reference/testing/). Expo docs change every SDK release (SDK 59 canaries are already on npm).
- **Vitest 5** needs Node >= 22.12 and Vite >= 6.4. `clearMocks` now defaults to `true` (https://vitest.dev/blog/vitest-5).
- **Node release model changes from v27:** annual releases, all lines become LTS (https://github.com/nodejs/Release). Node 26 is the Active LTS.
- **Prettier vs Expo conflict:** Expo documents `eslint-plugin-prettier` (https://docs.expo.dev/guides/using-eslint/), which Prettier generally advises against (https://prettier.io/docs/integrating-with-linters).
- **Biome and oxlint are now first-class options.** Next's create-next-app offers Biome (https://nextjs.org/docs/app/api-reference/cli/create-next-app), and oxlint's docs recommend replacing ESLint (https://oxc.rs/docs/guide/usage/linter.html). Their type-aware analysis is still maturing (see section 2).

## Open questions / could not verify

- **Expo E2E guidance is inconsistent between pages.** The EAS Workflows example uses Maestro (https://docs.expo.dev/eas/workflows/examples/e2e-tests/), and the unit-testing page recommends Maestro. The "E2E tests" guide, last modified 2026-12-03, now documents a framework called "e2e" (e2e.com, `@e2e-dev/*` packages). Its maintainer, maturity and launch date are not stated, and I did not consult e2e.com. Treat it as unverified until Expo's changelog announces it.
- **eslint-config-expo and ESLint 10.** The published 58.0.4 peer is `eslint >=8.10` (npm registry), but the `main` branch `package.json` declares `>=8.10 <10` (https://raw.githubusercontent.com/expo/expo/main/packages/eslint-config-expo/package.json). Whether Expo officially supports ESLint 10 is unconfirmed.
- **TypeScript version in Expo:** whether Expo supports TS 7 for `tsc` is not documented in the TypeScript guide. Only the template's `~6.0.3` pin is known.
- **Expo strictness:** Expo calls its default tsconfig "user-friendly" and makes `strict` opt-in. Because `expo/tsconfig.base` omits `strict`, TS 6's new default probably makes it on anyway. This is my inference, not stated by Expo.
- **`eslint-plugin-react-hooks` presets:** the React Compiler 1.0 post says compiler rules ship in both `recommended` and `recommended-latest`. The README describes `recommended-latest` as including "bleeding edge experimental" compiler rules. The exact difference between the two presets is unverified.
- **typescript-eslint TS 7 support:** no release date. The last maintainer update in issue #10940 is from 2026-09-29.
- **Vitest defaults:** the pages I read did not state the default coverage provider, environment or `globals`, so these are unverified.
- **RNTL v14 migration details:** the v14 migration page returned 404. The `test-renderer` peer dependency is known only from npm metadata.
- **oxlint type-aware linting:** the docs give no alpha, beta or stable label, only caveats.
- **Biome type-aware linting:** how its inference-based `types` rules compare to typescript-eslint type-checked rules is not documented.
- **husky maintenance:** the last release was 2024-11-18 and the repo gives no maintenance statement. It is still the tool lint-staged's README recommends.
- **gts:** support for ESLint 10 or TS 6+ is not stated. Its `package.json` pins `eslint ^9.37.0` and peers `typescript >=5`.
- **Google TS Style Guide:** the page shows no revision date.
- **eslint-plugin-boundaries flat config / ESLint 10:** its homepage only mentions ESLint 9. The npm peer is `eslint >=6`.
- **`node:test` mocking stability label:** not shown in the part of the page I read.

## Sources consulted (all accessed 2026-12-03)

TypeScript / Node
- https://github.com/microsoft/typescript/releases
- https://devblogs.microsoft.com/typescript/
- https://devblogs.microsoft.com/typescript/announcing-typescript-6-0/
- https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/
- https://devblogs.microsoft.com/typescript/announcing-typescript-7-1-beta/
- https://www.typescriptlang.org/tsconfig/
- https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-9.html
- https://nodejs.org/en/about/previous-releases
- https://github.com/nodejs/Release
- https://nodejs.org/api/typescript.html (v26.14.0 docs)
- https://nodejs.org/api/test.html (v26.14.0 docs)

Linting / formatting
- https://github.com/eslint/eslint/releases
- https://eslint.org/blog/2026/02/eslint-v10.0.0-released/
- https://eslint.org/docs/latest/use/configure/configuration-files
- https://eslint.org/docs/latest/rules/no-restricted-imports
- https://typescript-eslint.io/getting-started/ (v8.74.0)
- https://typescript-eslint.io/getting-started/typed-linting/
- https://typescript-eslint.io/users/configs/
- https://typescript-eslint.io/users/dependency-versions/
- https://typescript-eslint.io/blog
- https://github.com/typescript-eslint/typescript-eslint/issues/10940
- https://prettier.io/docs/option-philosophy
- https://prettier.io/docs/integrating-with-linters
- https://github.com/prettier/prettier/releases
- https://biomejs.dev/
- https://biomejs.dev/blog/
- https://biomejs.dev/linter/
- https://biomejs.dev/linter/domains/
- https://biomejs.dev/formatter/differences-with-prettier/
- https://biomejs.dev/guides/migrate-eslint-prettier/
- https://oxc.rs/docs/guide/usage/linter.html
- https://oxc.rs/docs/guide/usage/linter/type-aware.html
- https://oxc.rs/docs/guide/usage/formatter.html
- https://github.com/oxc-project/oxc/releases

Style guides / React
- https://google.github.io/styleguide/tsguide.html
- https://github.com/google/gts
- https://github.com/google/gts/releases
- https://github.com/google/gts/commits/main
- https://raw.githubusercontent.com/google/gts/main/package.json
- https://raw.githubusercontent.com/google/gts/main/tsconfig-google.json
- https://react.dev/reference/rules
- https://react.dev/reference/eslint-plugin-react-hooks
- https://react.dev/learn/react-compiler
- https://react.dev/blog/2025/10/07/react-compiler-1
- https://react.dev/versions
- https://github.com/facebook/react/blob/main/packages/eslint-plugin-react-hooks/README.md

Expo
- https://docs.expo.dev/llms.txt
- https://expo.dev/changelog
- https://docs.expo.dev/guides/using-eslint/
- https://docs.expo.dev/guides/typescript/
- https://docs.expo.dev/develop/unit-testing/
- https://docs.expo.dev/guides/using-e2e/
- https://docs.expo.dev/eas/workflows/examples/e2e-tests/
- https://docs.expo.dev/eas/workflows/introduction/
- https://docs.expo.dev/router/reference/src-directory/
- https://docs.expo.dev/router/reference/typed-routes/
- https://docs.expo.dev/router/basics/core-concepts/
- https://docs.expo.dev/router/reference/testing/
- https://github.com/expo/expo/tree/main/packages/eslint-config-expo
- https://raw.githubusercontent.com/expo/expo/sdk-58/packages/eslint-config-expo/package.json
- https://raw.githubusercontent.com/expo/expo/main/packages/eslint-config-expo/package.json
- https://raw.githubusercontent.com/expo/expo/main/packages/expo/tsconfig.base.json
- https://raw.githubusercontent.com/expo/expo/sdk-58/templates/expo-template-default/package.json
- https://oss.callstack.com/react-native-testing-library/ (redirect target of callstack.github.io/react-native-testing-library)

Next.js
- https://nextjs.org/blog
- https://nextjs.org/blog/next-16
- https://nextjs.org/docs/app/api-reference/config/eslint (lastUpdated 2026-11-06)
- https://nextjs.org/docs/app/api-reference/config/typescript (lastUpdated 2026-12-01)
- https://nextjs.org/docs/app/getting-started/project-structure (lastUpdated 2026-07-21)
- https://nextjs.org/docs/app/guides/data-security (lastUpdated 2026-11-11)
- https://nextjs.org/docs/app/guides/testing (lastUpdated 2026-02-03)
- https://nextjs.org/docs/app/guides/testing/vitest (lastUpdated 2026-11-17)
- https://nextjs.org/docs/app/guides/ci-build-caching (lastUpdated 2026-11-23)
- https://nextjs.org/docs/app/api-reference/cli/create-next-app (lastUpdated 2026-10-29)

Testing / architecture / hooks
- https://vitest.dev/guide/ (v5.1.2)
- https://vitest.dev/config/
- https://vitest.dev/blog/
- https://vitest.dev/blog/vitest-5
- https://github.com/sverweij/dependency-cruiser
- https://github.com/sverweij/dependency-cruiser/releases
- https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md
- https://www.jsboundaries.dev/
- https://typicode.github.io/husky/get-started.html
- https://github.com/typicode/husky/releases
- https://github.com/lint-staged/lint-staged

Package metadata (versions, peer dependencies, engines, publish dates)
- `https://registry.npmjs.org/<package>` and `/<package>/latest` for: typescript, eslint, typescript-eslint, prettier, @biomejs/biome, oxlint, vitest, jest, jest-expo, @testing-library/react-native, expo, eslint-config-expo, next, eslint-config-next, @next/eslint-plugin-next, eslint-plugin-react-hooks, eslint-config-prettier, dependency-cruiser, eslint-plugin-boundaries, husky, lint-staged, gts, @playwright/test
