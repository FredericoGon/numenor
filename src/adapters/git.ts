import { spawnSync } from "node:child_process";
import type { Git } from "../core/ports.ts";

function git(cwd: string, args: readonly string[]) {
  return spawnSync("git", [...args], {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

export const nodeGit: Git = {
  topLevel(cwd) {
    const run = git(cwd, ["rev-parse", "--show-toplevel"]);
    return run.status === 0 ? run.stdout.trim() : undefined;
  },
  hasTrackedChanges(root, except = []) {
    const excluded = except.map((path) => `:(exclude,literal)${path}`);
    const run = git(root, [
      "status",
      "--porcelain",
      "--untracked-files=no",
      "--",
      ".",
      ...excluded,
    ]);
    return run.status !== 0 || run.stdout.trim() !== "";
  },
  currentBranch(root) {
    const run = git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
    return run.status === 0 ? run.stdout.trim() : undefined;
  },
  resolveCommit(root, rev) {
    const run = git(root, [
      "rev-parse",
      "--verify",
      "--quiet",
      "--end-of-options",
      `${rev}^{commit}`,
    ]);
    return run.status === 0 ? run.stdout.trim() : undefined;
  },
  mergeBase(root, a, b) {
    const run = git(root, ["merge-base", a, b]);
    return run.status === 0 ? run.stdout.trim() : undefined;
  },
  showFile(root, rev, path) {
    const run = git(root, ["show", `${rev}:./${path}`]);
    return run.status === 0 ? run.stdout : undefined;
  },
  changedFiles(root, rev) {
    const tracked = git(root, [
      "diff",
      "--name-only",
      "--relative",
      "-z",
      "--no-renames",
      rev,
      "--",
      ".",
    ]);
    const untracked = git(root, ["ls-files", "--others", "--exclude-standard", "-z", "--", "."]);
    const names = [tracked, untracked].flatMap((run) =>
      run.status === 0 ? run.stdout.split("\0").filter((name) => name !== "") : [],
    );
    return [...new Set(names)];
  },
};
