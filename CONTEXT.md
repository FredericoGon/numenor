# Númenor

A coding-standards kit for TypeScript and Python projects. A project adopts it once, and from then on the same checks and written standards hold for every change, whether a person or an agent wrote it.

## The kit

**Númenor**:
The kit as a whole: its command-line tool, its presets and its pages, published as one versioned npm package.
_Avoid_: quality kit, framework, template

**Preset**:
The kit's configuration for one tool (Ruff, basedpyright, import-linter, pytest, ESLint), which a project's own config extends.
_Avoid_: profile, ruleset

**Kit page**:
One of the kit's written standards: the principles page, a language page, or a pattern page. Holds only what no tool can check.
_Avoid_: guideline, doc

**Stance**:
The kit's chosen position on advice the sources disagree on (for example deep modules over tiny functions), written as a stance with its reason, never as an absolute rule.

**Context budget**:
The most the kit adds to what an agent reads in one project, about 3,000 tokens in all. A test in this repo enforces it.

## In a project

**Adoption**:
Running `numenor init` in a project once: it commits the kit-owned files, records the baselines and writes the project's ADR. Adoption moves no existing code.
_Avoid_: install, setup

**Kit-owned files**:
What Númenor writes and rewrites on every upgrade: the `.numenor/` folder and the `numenor` dependency group. A project never edits them.

**Project standards page**:
The project's own `docs/coding-standards.md`. It links to the kit pages and holds only the project's own rules and lessons.

**Upgrade**:
Running `numenor upgrade` to move a project to a newer version of the kit. It rewrites only the kit-owned files, adds any new violations to the baseline, and produces a change a human reviews.

**Check**:
`numenor check`, run as `npm run check`: format check, lint, type check, import rules and tests in one command, plus the ratchet's own checks.
_Avoid_: lint (which is one part of it), CI

## The ratchet

**Baseline**:
The record of violations that existed when the project adopted the kit, or when an upgrade switched on a new rule: Ruff `per-file-ignores`, basedpyright's baseline file, and the list of legacy modules.

**Ratchet**:
The rule that a baseline can only shrink. New code must pass; old violations are paid down over time.

**Stale entry**:
A baseline entry for a violation that no longer exists. The check fails on it, because it would let that file regress unnoticed.

**Loosening**:
Any change that lets more code pass than before: editing kit-owned files, growing a baseline, relaxing a project's rule overrides, or adding an inline suppression comment (`# noqa`, `# type: ignore`, `# pyright: ignore`) to a Python file. The check fails on it; only a human loosens on purpose, and records why in an ADR.

**Debt**:
What remains in a project's baselines, as `numenor baseline --report` lists it. Paying it down is ordinary ticket work.

## Architecture

**Dependency rule**:
The core logic never depends on the outside world (files, network, processes, frameworks); the outside world depends on the core.

**Pattern**:
A layout of layers that applies the dependency rule for one kind of project. A project chooses one at adoption and records it in an ADR. v1 has the hexagonal pattern.

**Core**:
The layer holding the domain and its use cases. It owns the ports and does no I/O.
_Avoid_: domain layer, business layer

**Port**:
An interface the core owns for something it needs from the outside world.

**Adapter**:
The one module that reaches a given external system (an API, the filesystem, git) and implements the core's port for it.
_Avoid_: client, wrapper, service

**Entrypoint**:
A way in (the CLI, for example) that wires adapters into the core and holds no logic.

**Legacy module**:
A module that existed before adoption and sits outside the pattern's layers. Listed in the baseline; a new module outside the layers fails the check.
