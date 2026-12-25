# 11: `numenor init` shows the step lines and writes the check log

**What to build:** At the end of adoption, each language's `init` runs the check through `runCheckSteps` (`src/core/languages/python/init.ts`, `typescript/init.ts`, `java/init.ts`) and then prints its own section about it (`adoptionCheckSection` in `src/core/adoption-check.ts`). Make that check use the same reporter as `numenor check` (ticket 01): it prints the step lines as the steps finish, through the output port, and writes the check log `node_modules/.cache/numenor/check.log`. `init`'s own summary and its check section follow, as today.

`init` must not count the log among the files it wrote. Today `recordWrites` in `src/core/init-undo.ts` wraps `ports.fs` and remembers every write, and `writeWarnings` in `src/core/ignored-files.ts` warns about written files git ignores. If the log went through the recording ports, `init` would warn that git ignores the log and its undo commands would remove it. Write the log through the unwrapped file system, or leave it out of what `recordWrites` records.

The closing line of `adoptionCheckSection` ("run `npm run check` to see the details") may now point at the log instead; keep the rest of its wording.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] `init` in a Python, a TypeScript and a Java project prints the step lines of its check before its summary
- [ ] After `init`, the check log holds the check's full output
- [ ] Neither `init`'s warnings about ignored files nor its undo commands mention the log
- [ ] Tests in `test/init.test.ts`, `test/init-typescript.test.ts`, `test/init-java.test.ts` and `test/init-warnings.test.ts` (or `test/init-undo.test.ts`) cover the above, and the existing `init` tests pass with their expectations updated to the new lines
