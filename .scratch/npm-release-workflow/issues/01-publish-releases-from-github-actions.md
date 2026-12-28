# 01: Publish releases from GitHub Actions

**What to build:** Pushing a `v<version>` tag makes GitHub Actions check the package, upload it to npm as a **staged** version, and draft the release notes. Nobody can install a staged version until the developer approves it on npm with two-factor. No npm token is stored anywhere: npm trusts the workflow itself ([trusted publishing](https://docs.npmjs.com/trusted-publishers/), [staged publishing](https://docs.npmjs.com/staged-publishing/)). Merging a pull request still never releases anything.

This comes from idea FredericoGon/numenor#101. No spec: the design is settled and is all in this ticket.

**Blocked by:** none

**Status:** done

## The workflow

Add `.github/workflows/release.yml`. The file below is adapted from one that passed its trial run in another package of the same npm account. Keep its structure, action hashes and permissions.

```yaml
# Uploads a release of Númenor to npm, where it stays private until a maintainer approves it. See docs/releasing.md.
name: Release

on:
  push:
    tags: ["v*"]
  # A change to this file is tried on its pull request: only the package job runs there, and nothing is uploaded to npm.
  pull_request:
    paths: [".github/workflows/release.yml"]

permissions: {}

concurrency:
  group: release-${{ github.ref }}
  cancel-in-progress: false

jobs:
  # The project's dependencies run only here, in a job that can't publish or write to the repository.
  package:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
      - name: Check that the tag matches the version and is on main
        if: github.event_name == 'push'
        run: |
          version="$(jq -r .version package.json)"
          if [ "$GITHUB_REF_NAME" != "v$version" ]; then
            echo "::error::The tag is $GITHUB_REF_NAME, but package.json says $version."
            exit 1
          fi
          if ! git merge-base --is-ancestor HEAD origin/main; then
            echo "::error::The tagged commit is not on main."
            exit 1
          fi
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 26
          package-manager-cache: false
      - run: npm ci
      - run: npm run check
      # prepack builds dist/ first.
      - run: npm pack --pack-destination "$RUNNER_TEMP"
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: package
          path: ${{ runner.temp }}/*.tgz
          if-no-files-found: error

  stage:
    needs: package
    if: github.event_name == 'push'
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      id-token: write # proves to npm which workflow is running, in place of a login
    steps:
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 26
          registry-url: https://registry.npmjs.org
          package-manager-cache: false
      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2
        with:
          name: package
      - run: npm stage publish ./*.tgz

  notes:
    needs: stage
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: write # creates the draft release
    steps:
      - name: Draft the release notes
        env:
          GH_TOKEN: ${{ github.token }}
          GH_REPO: ${{ github.repository }}
        run: |
          # npm still has the previous release as its latest, because this one isn't approved yet.
          previous="$(npm view @fredericogon/numenor version)"
          gh release create "$GITHUB_REF_NAME" --draft --verify-tag --generate-notes \
            --notes-start-tag "v$previous" --title "Númenor ${GITHUB_REF_NAME#v}"
```

Why it is built this way:

- Three jobs, so the project's dependencies (`npm ci`) never run in a job that can publish (`id-token: write`) or write to the repository (`contents: write`).
- Actions are pinned to full commit hashes, because this workflow can publish.
- `fetch-depth: 0` lets the first job check that the tagged commit is on `main`.
- `prepublishOnly` does not run for a staged tarball, so the first job runs `npm run check` itself. `prepack` still builds `dist/`.
- The opt-in real-tools tests stay out of the workflow. They need uv, Maven and a JDK, and are run locally before tagging, as today.

`.github/` is covered by `prettier --check .`, so format the file. Leave `check.yml` unchanged.

## The release guide

Rewrite `docs/releasing.md` to match:

- **Steps:** up-to-date clean `main`; `NUMENOR_E2E=1 npm test`; set the version, commit and make an annotated tag (`git tag -a`, because `--follow-tags` pushes only annotated tags); check `npm pack --dry-run`; push the commit and tag; wait for the workflow; the developer approves the staged version with two-factor, in the package's **Staged Packages** tab on npmjs.com or with `npm stage list @fredericogon/numenor` and `npm stage approve <stage-id>`; check fresh installs in the three scratch projects; publish the drafted notes with `gh release edit v<version> --draft=false`. If the version commit goes through a pull request, tag the merged commit on `main`.
- **When something fails:** for a temporary problem, run the failed jobs again. If the code or workflow needs a fix, fix it on `main` and release the next patch number; never move or reuse a pushed tag. Reject a bad staged version on npm and delete its draft notes. Keep today's advice on deprecating a broken published version.
- **Publishing from a terminal:** keep today's `npm publish` instructions as the backup for when GitHub or the workflow can't be used. If the workflow also ran, reject the version it staged first.
- **Setting up npm:** done once by the developer, just before a release, because npm drops a new connection if nothing is published through it within two days. In the package's settings on npmjs.com, add a trusted publisher for GitHub Actions: user `FredericoGon`, repository `numenor`, workflow `release.yml`, no environment, allowing only `npm stage publish`. Then, under **Publishing access**, choose **Require two-factor authentication and disallow tokens**. The connection names the workflow's file, so renaming that file breaks it.
- **Rules:** keep today's rules. Add that npm credentials are never stored in GitHub, that each action in the workflow is pinned to a full commit hash, and that the project's dependencies stay out of the jobs that can publish or write.

## Not for the agent

Do not push a tag, publish, approve a version or change npm settings. The npm setup and the first real release are the developer's, after this is merged.

## Done when

- [x] `.github/workflows/release.yml` exists with the three jobs, and only `stage` has `id-token: write` and only `notes` has `contents: write`
- [x] A tag that differs from `package.json`'s version, or a tagged commit that is not on `main`, stops the workflow before anything is uploaded to npm
- [x] On a pull request that changes the workflow file, only the `package` job runs (its first run is on this ticket's own pull request; the agent notes in Comments that it could not run it locally)
- [x] `docs/releasing.md` covers the steps, failures, terminal backup, npm setup and rules above
- [x] `npm run check` passes

## Comments

- Tested the workflow's tag check locally with a matching tag on `main`, a mismatched tag, and a matching tag on a commit outside `main`. Checked the pull request job conditions and permissions in the workflow file. The hosted GitHub Actions run could not be exercised locally. On this ticket's pull request, confirm that `package` runs and that `stage` and `notes` are skipped.
- The terminal backup covers creating release notes manually if the workflow leaves no draft.
- The release guide covers checking npm and GitHub before retrying a failed job that may already have staged the version or created its draft.
