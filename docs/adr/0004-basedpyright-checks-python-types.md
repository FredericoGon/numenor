# basedpyright checks Python types

Python projects use basedpyright in its strict mode. It is the only type checker that fits both of the kit's other decisions: its `extends` lets a project's config build on the kit's preset in `.numenor/` (ADR 0002), and its committed baseline file records existing errors so only new ones fail (ADR 0003).

## Considered options

- **mypy `--strict`**: the most established, but it cannot extend another config file, so the kit would write into `pyproject.toml` between markers, and its ratchet would be a coarse per-module override list.
- **ty**: the fastest, but its 1.0 is very new, and no `extends` or baseline could be found in its configuration.
