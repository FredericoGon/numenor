#!/usr/bin/env node
import { readPackageVersion } from "../adapters/package-version.ts";
import { main } from "./main.ts";

const result = main(process.argv.slice(2), { version: readPackageVersion(), cwd: process.cwd() });
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.exitCode;
