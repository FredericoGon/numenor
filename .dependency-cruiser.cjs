/** Layer rules of the hexagonal pattern, enforced on Númenor's own code. */
const IO_MODULES = "^(node:)?(fs|fs/promises|child_process|net|http|https)$";

module.exports = {
  forbidden: [
    {
      name: "core-not-to-outer-layers",
      comment: "core imports neither adapters nor entrypoints",
      severity: "error",
      from: { path: "^src/core/" },
      to: { path: "^src/(adapters|entrypoints)/" },
    },
    {
      name: "core-not-to-node-io",
      comment: "core does no I/O; it talks to ports",
      severity: "error",
      from: { path: "^src/core/" },
      to: { path: IO_MODULES, dependencyTypes: ["core"] },
    },
    {
      name: "engine-not-to-a-language",
      comment:
        "the shared engine reaches a language only through the Language interface; the registry is the one place that names them",
      severity: "error",
      from: { path: "^src/core/", pathNot: "^src/core/languages/" },
      to: { path: "^src/core/languages/[^/]+/" },
    },
    {
      name: "languages-independent",
      comment: "a language's directory does not import another language's",
      severity: "error",
      from: { path: "^src/core/languages/([^/]+)/" },
      to: { path: "^src/core/languages/[^/]+/", pathNot: "^src/core/languages/$1/" },
    },
    {
      name: "adapters-not-to-entrypoints",
      comment: "adapters do not import entrypoints",
      severity: "error",
      from: { path: "^src/adapters/" },
      to: { path: "^src/entrypoints/" },
    },
  ],
  options: {
    tsConfig: { fileName: "tsconfig.json" },
    doNotFollow: { path: "node_modules" },
  },
};
