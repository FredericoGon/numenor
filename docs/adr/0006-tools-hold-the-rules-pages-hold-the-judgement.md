# Tools hold the rules; pages hold only the judgement, within a context budget

Everything an agent reads takes room in its context window, but a check it runs costs nothing until it reports a violation. So any rule a tool can check lives in the tool (including Clean Code's mechanical rules, which exist as lint rules that are off by default), and the kit pages hold only judgement calls, the principles and the chosen pattern. A project receives only the pages for its language and pattern, and pages link to existing skills and to `CONTEXT.md` rather than repeat them.

All the kit adds to one project stays under about 3,000 tokens, roughly a few percent of what an agent already reads at the start of a run. A test in this repo enforces the budget.

The principles page takes a stance where the sources disagree: deep modules over tiny functions (generous length and complexity limits as a backstop only); comments say why, never what; test-first for behaviour changes, through public interfaces; and interfaces only where the core needs the outside world (a port with one real adapter is fine, since the test's fake is the second).

## Considered options

- **Full written standards with every rule spelled out**: rejected; it costs context on every run for rules a tool enforces better.
- **No written pages at all**: rejected; the architecture and the judgement calls cannot be checked by a tool, and the reviewer needs something to judge against.
