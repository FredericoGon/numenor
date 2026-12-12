# Adoption commits the kit into the project; the kit owns one folder

An agent sandbox sees only the project's own worktree, so everything the kit brings must end up committed in the project (or installed from its pinned `package.json`), never read from outside at run time. Adoption (`numenor init`) happens once: it writes the kit-owned files and the project commits them. Nothing changes until a human runs `numenor upgrade` and reviews the result, so a new kit version never quietly changes how agents behave in a project.

The kit owns exactly two things in a project, and rewrites them whole on every upgrade:

- the `.numenor/` folder: presets and kit pages;
- the `numenor` dependency group in `pyproject.toml` (the pinned tool versions).

The project's own configs extend the presets (`extend = ".numenor/ruff.toml"`, basedpyright's `extends`) and its own `docs/coding-standards.md` links to the kit pages. Where a tool cannot extend another file, the kit writes only that tool's few required lines between markers, as an exception. The command-line tool is an npm package, because every project that runs Isengard already has Node and a `package.json`, Python ones included.

## Considered options

- **Mount the kit read-only into sandboxes** (like shared docs in the backlog): rejected; it breaks wherever the folder is missing and leaves nothing in the project's history.
- **Copy at every run**: rejected; behaviour would change without review.
- **Mix the kit's content into the project's files between markers**: rejected as the default; upgrades would produce noisy diffs and conflicts with the project's edits.
- **A Python tool run with `uvx`**: rejected; two tools to maintain, and Node is already everywhere the kit is used.
