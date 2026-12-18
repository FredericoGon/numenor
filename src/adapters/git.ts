import { spawnSync } from "node:child_process";
import type { Git } from "../core/ports.ts";

function git(cwd: string, args: readonly string[], isolated = false, input?: string) {
  let env: NodeJS.ProcessEnv | undefined;
  if (isolated) {
    env = { ...process.env };
    delete env.GIT_DIR;
    delete env.GIT_WORK_TREE;
    delete env.GIT_INDEX_FILE;
    delete env.GIT_COMMON_DIR;
    delete env.GIT_OBJECT_DIRECTORY;
    delete env.GIT_ALTERNATE_OBJECT_DIRECTORIES;
  }
  return spawnSync("git", [...args], {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...(input === undefined ? {} : { input }),
    ...(env === undefined ? {} : { env }),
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
  ignoredFiles(root, paths) {
    if (paths.length === 0) return [];
    const run = git(root, ["check-ignore", "--stdin", "-z"], false, `${paths.join("\0")}\0`);
    if (run.status !== 0) return [];
    return run.stdout.split("\0").filter((name) => name !== "");
  },
  initSnapshot(dir) {
    if (git(dir, ["init", "-q"], true).status !== 0) return false;
    // --force: a project can track a file its .gitignore matches.
    const add = git(dir, ["-c", "core.autocrlf=false", "add", "-A", "--force"], true);
    if (add.status !== 0) return false;
    const commit = git(
      dir,
      [
        "-c",
        "core.autocrlf=false",
        "-c",
        "user.name=numenor",
        "-c",
        "user.email=numenor@localhost",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-q",
        "--no-verify",
        "--allow-empty",
        "-m",
        "numenor snapshot",
      ],
      true,
    );
    return commit.status === 0;
  },
  modifiedFiles(dir) {
    const run = git(
      dir,
      [
        "-c",
        "core.autocrlf=false",
        "diff",
        "--name-only",
        "--relative",
        "-z",
        "--no-renames",
        "HEAD",
        "--",
        ".",
      ],
      true,
    );
    if (run.status !== 0) return undefined;
    return run.stdout.split("\0").filter((name) => name !== "");
  },
};
