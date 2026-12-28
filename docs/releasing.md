# Releasing Númenor

Númenor is published to npm as `@fredericogon/numenor`. Projects pin an exact version, so a release reaches a project only when that project runs `numenor upgrade` on a branch of its own.

A push of a `v<version>` tag starts the **Release** workflow. It checks and packs Númenor, uploads the tarball to npm as a staged version, and drafts GitHub release notes. The version becomes installable after a maintainer approves it with two-factor authentication. Merging a pull request alone leaves the package and release notes untouched. [npm staged publishing](https://docs.npmjs.com/staged-publishing/)

## Steps

1. Start from an up-to-date `main` with a clean working tree.
2. Run the end-to-end tests with real tools using `NUMENOR_E2E=1 npm test`. Run these locally before tagging.

   This needs `uv`, `npm`, `mvn` and JDK 21 (or newer) on the path, plus network access to PyPI, npm and Maven Central when local caches (`~/.m2`, npm and uv) are cold. Without `NUMENOR_E2E=1`, the end-to-end tests are skipped.

3. Pick a patch version for fixes, a minor version for new behaviour or a preset that adds rules, or a major version (once past 1.0) for changes that break adopted projects. While below 1.0, breaking changes bump the minor version.
4. Set the version, commit it and create an annotated tag.

       npm version <patch|minor|major> --no-git-tag-version
       git commit -am "Release Númenor <version>"
       git tag -a -m "Númenor <version>" v<version>

   If the version commit goes through a pull request, update your local `main` after merging and tag the merged commit there.

5. Run `npm pack --dry-run` and check that the package contains only `dist/`, `kit/`, `README.md`, `LICENSE` and `package.json`.
6. Push the commit and tag with `git push origin main --follow-tags`. The `--follow-tags` option only pushes annotated tags. Wait for the **Release** workflow to finish, including the draft notes job.
7. Get the maintainer's approval through a link, so that they don't have to look for the version on npmjs.com:
   1. Take the stage id (`staged with id ...`) and the shasum from the log of the workflow's `stage` job.
   2. Ask the maintainer whether they are ready, on their phone if they have that set up. Each npm link stops working after about five minutes, so send one only when they say yes, and offer a new one if it runs out.
   3. Check `npm whoami`. If it fails, run `npm login` and give the maintainer its link first.
   4. Check that `npm stage view <stage-id>` shows this version and the same shasum. If it doesn't, stop: don't ask for the approval.
   5. Run `npm stage approve <stage-id>` in an interactive terminal (npm 11.15.0 or later). It prints an `Authenticate your account at:` link and waits. Give the maintainer that link and say which version it approves. The two-factor step is always theirs.

   As a backup, the maintainer can approve the version on npmjs.com, under **Staged Packages**.

8. Check fresh installs in the three scratch projects, one each for Python, TypeScript and Java. Run `npm install -D --save-exact @fredericogon/numenor@<version>`, then `npx --no numenor init ...` and `npm run check`. A new version can take a few minutes to show up on the registry.
9. Publish the drafted release notes with `gh release edit v<version> --draft=false`.

## When something fails

- For a temporary problem, use **Re-run failed jobs** in GitHub Actions.
  - If `stage` failed, first check **Staged Packages** on npm. If npm already staged this version, reject it and wait for it to disappear from the list before rerunning the failed jobs. npm only accepts one staged copy of a version.
  - If `notes` failed, check GitHub Releases for a draft for this tag. If the draft exists and its notes are correct, continue with approval. Otherwise, delete the incomplete draft if present and rerun the failed jobs.
- If `npm login` stops waiting and asks for a username, its link has probably expired. Stop it, and start again when the maintainer is ready.
- If the code or workflow needs a fix, fix it on `main` and release the next patch version. Never move or reuse a pushed tag.
- Reject a bad staged version on npm and delete its draft notes on GitHub if the workflow created them.
- If a broken version is already published, publish a fixed patch version and deprecate the broken one with `npm deprecate @fredericogon/numenor@<version> "<reason>"`.

## Publishing from a terminal

Use this backup when GitHub or the workflow is unavailable. Follow the steps through `npm pack --dry-run` on a clean `main`. If the workflow also ran, reject the version it staged on npm before publishing from the terminal.

Run `npm publish` in an interactive terminal with its output attached so npm can wait for two-factor approval. `prepublishOnly` runs `npm run check`, and `prepack` rebuilds `dist/` from scratch. Open the `Authenticate your account at:` link in a browser where you're signed in to npm and complete the two-factor step. A non-interactive publish fails with `EOTP`. If you get `404 Not Found - PUT`, refresh your npm login with `npm login` and retry. [npm interactive two-factor authentication](https://docs.npmjs.com/accessing-npm-using-2fa/)

Push the commit and annotated tag if they still need pushing when GitHub is available. If this push runs the workflow after publication, npm rejects staging the published version. Check fresh installs and publish the release notes on GitHub, creating them manually if there is no draft.

## Setting up npm

The developer sets up trusted publishing once, just before a release. npm expires an unused connection after two days, so complete the first release within that window. [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)

1. In the package settings on npmjs.com, add a trusted publisher for **GitHub Actions**. Enter `FredericoGon` for the user, `numenor` for the repository and `release.yml` for the workflow. Leave the environment blank and allow only `npm stage publish`.
2. Under **Publishing access**, choose **Require two-factor authentication and disallow tokens**, then save the package settings.

The trusted publisher is tied to the workflow filename. Renaming `release.yml` breaks the connection.

## Rules

- Never commit npm credentials or store them in GitHub. For terminal publishing, `npm login` keeps your credentials in your user-level `~/.npmrc`.
- Never publish from a branch other than `main`, or with uncommitted changes.
- Never reuse a published version.
- Pin every action in the release workflow to a full commit hash.
- Keep the project's dependencies in the `package` job. Only `stage` can publish to npm, and only `notes` can write to the repository.
