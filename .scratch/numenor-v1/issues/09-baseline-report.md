# 09: `numenor baseline --report`

**What to build:** The debt report (spec, "Upgrades and debt"; story 28). `numenor baseline --report` lists, per file, the remaining entries of each kind (format, lint with rule codes, types with rule names, architecture for legacy modules), then totals per kind and overall. Files are sorted by total entries, most first, so the biggest debts come first. It changes nothing.

**Blocked by:** 05, 06

**Status:** ready-for-agent

- [ ] On a fixture project with all four kinds of debt, the report lists every entry once and the totals add up
- [ ] An adopted project with no debt prints that it has none
- [ ] Tested through the CLI entry
