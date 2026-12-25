#!/usr/bin/env node
import { nodeOutput } from "../adapters/output.ts";
import { readPackageVersion } from "../adapters/package-version.ts";
import { main } from "./main.ts";

const result = main(process.argv.slice(2), {
  version: readPackageVersion(),
  cwd: process.cwd(),
  ports: { output: nodeOutput },
});
if (result.stdout !== "") nodeOutput.write(result.stdout);
if (result.stderr !== "") nodeOutput.writeError(result.stderr);
process.exitCode = result.exitCode;
