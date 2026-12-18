# 06: `init` warns about ignored files and files outside the project

**What to build:** After writing, `init` asks git which of the files it wrote are ignored (`git check-ignore`, through the git port) and adds a warning per file to its summary: the file is not in the adoption commit unless added with `git add -f`, or the ignore rule changes. In a subfolder adoption it also lists the files written outside the project folder (the guidance section in the repository root's `CLAUDE.md` or `AGENTS.md`). `upgrade` gives the same warning for files it writes.

**Blocked by:** 05 (both change `init`'s summary)

**Status:** done

- [x] A project whose `.git/info/exclude` lists `package.json` gets a warning naming it (test)
- [x] A subfolder adoption whose root `CLAUDE.md` is ignored gets a warning naming it, and a line listing files outside the folder
- [x] A project with nothing ignored gets no warning

## Comments

- New `Git.ignoredFiles` (`git check-ignore --stdin -z`; tracked files are not reported). Warnings are inserted before the closing `Next:` line by `src/core/ignored-files.ts`, for all three languages' `init` and for `upgrade` (files written through the file system port; `package-lock.json`/`uv.lock` written by tools are only checked for `init`).
