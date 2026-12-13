import { join } from "node:path";
import { readProjectSettings } from "./check.ts";
import type { CliResult } from "./cli.ts";
import { computeBranchLoosenings, looseningFingerprint } from "./loosening.ts";
import type { Ports } from "./ports.ts";
import { findProject } from "./project-folder.ts";

function fail(message: string): CliResult {
  return { exitCode: 1, stdout: "", stderr: `numenor approve-loosening: ${message}\n` };
}

function parseReason(args: readonly string[]): string | { error: string } {
  let reason: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    const [flag = "", inline] = arg.split(/=(.*)/s, 2);
    if (flag !== "--reason") {
      return { error: `unknown argument: ${arg} (expected --reason "<why>")` };
    }
    const value = inline ?? args[++i];
    if (value === undefined) return { error: "--reason needs a value" };
    reason = value;
  }
  if (reason === undefined) return { error: 'missing --reason "<why>"' };
  if (reason.trim() === "") return { error: "--reason must not be empty" };
  return reason.trim();
}

function slugFromReason(reason: string): string {
  const ascii = reason
    .normalize("NFKD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const slug = ascii
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return slug === "" ? "approved" : slug;
}

function nextAdrPath(ports: Ports, root: string, mergeBase: string, slug: string): string {
  let max = 0;
  for (const entry of ports.fs.readDirectory(join(root, "docs/adr"))) {
    const match = /^(\d+)-/.exec(entry);
    if (match !== null) {
      const num = Number(match[1]);
      if (num > max) max = num;
    }
  }
  let next = max + 1;
  let relPath = `docs/adr/${String(next).padStart(4, "0")}-loosen-${slug}.md`;
  while (ports.git.showFile(root, mergeBase, relPath) !== undefined) {
    next += 1;
    relPath = `docs/adr/${String(next).padStart(4, "0")}-loosen-${slug}.md`;
  }
  return relPath;
}

function formatAdr(reason: string, loosenings: readonly string[], fingerprint: string): string {
  const title = (reason.split("\n")[0] ?? reason).trim();
  return [
    `# Loosen coding standards: ${title}`,
    "",
    reason,
    "",
    "## Loosenings",
    "",
    ...loosenings.map((item) => `- ${item}`),
    "",
    `Númenor-loosening: ${fingerprint}`,
    "",
  ].join("\n");
}

export function approveLoosening(args: readonly string[], cwd: string, ports: Ports): CliResult {
  const parsed = parseReason(args);
  if (typeof parsed !== "string") return fail(parsed.error);

  const root = findProject(ports, cwd)?.folder;
  if (root === undefined) return fail("not inside a git repository");

  const settings = readProjectSettings(ports, root);
  if (typeof settings === "string") return fail(settings);

  const branch = computeBranchLoosenings(ports, root, settings);
  if (branch.status === "error") return fail(branch.message);
  if (branch.status === "skipped") {
    return fail(`no loosenings to approve (${branch.note})`);
  }
  if (branch.loosenings.length === 0) {
    return fail(`no loosenings found compared with base branch "${settings.baseBranch}"`);
  }

  const fingerprint = looseningFingerprint(branch.loosenings);
  const slug = slugFromReason(parsed);
  const relPath = nextAdrPath(ports, root, branch.mergeBase, slug);
  ports.fs.writeText(join(root, relPath), formatAdr(parsed, branch.loosenings, fingerprint));

  const lines = [
    `Wrote ${relPath} (${String(branch.loosenings.length)} loosenings):`,
    ...branch.loosenings.map((item) => `  ${item}`),
    `Númenor-loosening: ${fingerprint}`,
    "",
  ];
  return { exitCode: 0, stdout: lines.join("\n"), stderr: "" };
}
