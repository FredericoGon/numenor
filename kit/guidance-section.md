## Coding standards

The project's standards are in `docs/coding-standards.md`, which links to the kit pages. Read it before you write code.

Run `npm run check` before you finish, and fix every failure it reports. Do not cut its output with `tail`, `grep` or a redirect to a file; it is already short. Read the check log it names when you need more.

Never loosen the standard to make a check pass: do not edit `.numenor/`, grow a baseline, add an ignore or relax a rule. Do not run `numenor approve-loosening`; only a human decides to loosen.
