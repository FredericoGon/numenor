# Lessons

- ESLint 10 looks up the config per file. A kit config file under `kit/` (for example `kit/typescript/eslint.config.js`) is loaded for the files beside it, so the repo's own `eslint.config.js` must ignore that folder, or `npm run check` fails on the kit's imports.
- Test files that parse JSON must cast the result (`as {...}`), or the repo's strict lint rejects the member access.
