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

Run `npm run check` before finishing.
