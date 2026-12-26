# Númenor

## Agent skills

### Issue tracker

Local markdown: specs and tickets live as files under `.scratch/<feature-slug>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary, recorded as a `Status:` line in each ticket: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `CONTEXT.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Public repo

This repo is public. Nothing in it names the projects that adopt Númenor, people, or work details. Examples use generic names such as `myapp`.

## Research

`docs/research/` holds the primary-source research the kit's choices rest on (TypeScript, Python, and the architecture principles). Cite it when a choice needs a reason; don't repeat it in the kit's pages.

## Before finishing

Run `npx prettier --write <files you changed>` first, then `npm run check` before finishing. The check runs `prettier --check .`, and hand-written edits often fail it.

## Regenerating fixtures

`npm run fixtures` runs the real tools through uv on every project in `test/fixtures/projects/`. In an agent sandbox, uv's first downloads can be slow, and a command that prints nothing for 10 minutes ends the agent's run. So:

- regenerate only what you changed: `npm run fixtures -- <project> [<project> ...]`;
- always run it under a time limit, for example `timeout 300 npm run fixtures -- legacy`, and retry once if it times out.

## Real-tools tests

`test/e2e.test.ts` holds the opt-in real-tools tests, including the Java project (built inline in the test). Run them with `NUMENOR_E2E=1 npx vitest run test/e2e.test.ts -t Java` in the background: they take longer than a foreground command's 2-minute limit.

## Step counts in check tests

The loosening guard is skipped when the check runs on the base branch (or at its commit with a detached HEAD), and when the base branch has not adopted Númenor yet; on any other branch it runs. So a summary such as "All N steps passed, K skipped." depends on the branch the test's repository is on: set up that branch before writing the expected counts.

## Check log in test repositories

`numenor check` and `numenor init` write `node_modules/.cache/numenor/check.log`, next to a `.gitignore` holding `*` that makes the folder ignore itself. Throwaway git repositories in tests therefore need no `node_modules/` line in their `.gitignore` for the log; don't add one, or it hides a log that git would otherwise see.

## Standard output of the CLI

The CLI writes to standard output synchronously through `nodeOutput` (`src/adapters/output.ts`), which must survive a reader that stops early (`EPIPE`, as with `| head -1`) and a non-blocking pipe with a slow reader (`EAGAIN`). Write anything that must be kept, such as the check log, before printing. When you change what the check prints, build first (`npm run build`) and try `node <repo>/dist/entrypoints/cli.js check | head -1` and a slow reader in an adopted project (this repository itself has no `numenor.json`); `test/output-child.ts` drives these cases in the tests.
