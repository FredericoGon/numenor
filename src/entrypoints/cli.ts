#!/usr/bin/env node
import { readPackageVersion } from "../adapters/package-version.ts";
import { runCli } from "../core/cli.ts";

const result = runCli(process.argv.slice(2), readPackageVersion());
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.exitCode;
