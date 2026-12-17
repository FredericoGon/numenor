# Releasing Númenor

Númenor is published to npm as `@fredericogon/numenor`. Projects pin an exact version, so a release reaches a project only when that project runs `numenor upgrade` on a branch of its own.

## Steps

1. Start from an up-to-date `main` with a clean working tree.
2. Run the end-to-end test with real tools: `NUMENOR_E2E=1 npm test`.

   This needs `uv`, `npm`, `mvn` and JDK 21 (or newer) on the path, plus network access to PyPI, npm and Maven Central when local caches (`~/.m2`, npm and uv) are cold. Without `NUMENOR_E2E=1`, the end-to-end tests are skipped.

3. Pick the version: patch for fixes, minor for new behaviour or a preset that adds rules, major (once past 1.0) for changes that break adopted projects. While below 1.0, breaking changes bump the minor version.
4. Set the version, commit it and tag:

       npm version <patch|minor|major> --no-git-tag-version
       git commit -am "Release Númenor <version>" && git tag -a -m "Númenor <version>" v<version>

5. Check the package contents with `npm pack --dry-run`: only `dist/`, `kit/`, `README.md`, `LICENSE` and `package.json`.
6. Publish: `npm publish`. `prepublishOnly` runs `npm run check`, and `prepack` rebuilds `dist/` from scratch first.

   Run it in an interactive terminal: without one, npm can't wait for two-factor approval and fails at once with `EOTP`. Don't pipe its output either. npm prints an `Authenticate your account at:` link and waits. Open it in a browser where you're signed in to npm and complete the two-factor step there. A `404 Not Found - PUT` error means the npm login expired: run `npm login` and publish again.

7. Push the commit and the tag: `git push origin main --follow-tags`.
8. Check it installs in three scratch projects, one each for Python, TypeScript and Java: `npm install -D --save-exact @fredericogon/numenor@<version>`, then `npx --no numenor init ...` and `npm run check`. A new version can take a few minutes to show up on the registry.

## Rules

- Never commit npm credentials. Log in with `npm login`; the token stays in your user-level `~/.npmrc`, outside this repo.
- Never publish from a branch other than `main`, or with uncommitted changes.
- A published version can't be reused. If a release is broken, publish a fixed patch version and deprecate the broken one with `npm deprecate @fredericogon/numenor@<version> "<reason>"`.
