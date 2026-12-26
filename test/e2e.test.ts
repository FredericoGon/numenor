import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { main } from "../src/entrypoints/main.ts";

const enabled = process.env.NUMENOR_E2E === "1";
const TEN_MINUTES = 10 * 60 * 1000;
const temps: string[] = [];

afterAll(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): void {
  const run = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
}

function write(dir: string, path: string, text: string): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}

function numenor(dir: string, ...args: string[]) {
  return main(args, { version: "0.0.0", cwd: dir });
}

/** A throwaway Python project with violations in existing code, committed on `main`. */
function throwawayProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "numenor-e2e-"));
  temps.push(dir);
  cpSync(new URL("fixtures/projects/legacy", import.meta.url).pathname, dir, { recursive: true });
  write(dir, ".gitignore", "node_modules/\n");
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "t@example.com");
  git(dir, "config", "user.name", "t");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "start");
  return dir;
}

describe.skipIf(!enabled)("end to end with real uv and tools (NUMENOR_E2E=1)", () => {
  it(
    "holds the ratchet: init passes, new violations fail, loosening needs approval",
    () => {
      const dir = throwawayProject();

      const init = numenor(
        dir,
        ...["init", "--python", "--pattern", "hexagonal", "--package", "myapp"],
      );
      expect(init.stderr).toBe("");
      expect(init.exitCode).toBe(0);
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "adopt");

      const adopted = numenor(dir, "check");
      expect(adopted.stderr).toBe("");
      expect(adopted.exitCode).toBe(0);

      write(dir, "myapp/core/fresh.py", "import os\n\n\ndef bad( x ):\n    return x\n");
      const withNewViolation = numenor(dir, "check");
      expect(withNewViolation.exitCode).toBe(1);
      expect(withNewViolation.stdout).toContain("FAILED");
      rmSync(join(dir, "myapp/core/fresh.py"));

      git(dir, "checkout", "-q", "-b", "feature");
      const legacy = join(dir, "myapp/legacy.py");
      writeFileSync(legacy, `${readFileSync(legacy, "utf8")}\n# total([1, 2])\n`);
      const pyprojectPath = join(dir, "pyproject.toml");
      const pyproject = readFileSync(pyprojectPath, "utf8").replace('"I001"]', '"I001", "ERA001"]');
      writeFileSync(pyprojectPath, pyproject);
      const grown = numenor(dir, "check");
      expect(grown.exitCode).toBe(1);
      expect(grown.stdout).toContain("lint baseline: added myapp/legacy.py ERA001");

      const approve = numenor(dir, "approve-loosening", "--reason", "legacy code needs ERA001");
      expect(approve.stderr).toBe("");
      expect(approve.exitCode).toBe(0);
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "approve loosening");

      const approved = numenor(dir, "check");
      expect(readFileSync(join(dir, "node_modules/.cache/numenor/check.log"), "utf8")).toContain(
        "approved in",
      );
      expect(approved.stdout).toContain("passed   loosening guard");
      expect(approved.exitCode).toBe(0);
    },
    TEN_MINUTES,
  );

  it(
    "rejects a blanket noqa and a bare type: ignore in new code",
    () => {
      const dir = throwawayProject();
      numenor(dir, ...["init", "--python", "--pattern", "hexagonal", "--package", "myapp"]);
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "adopt");
      write(
        dir,
        "myapp/core/fresh.py",
        "import os  # noqa\n\nvalue: int = 'a'  # type: ignore\nother: int = 'b'  # pyright: ignore\n",
      );
      const result = numenor(dir, "check");
      expect(result.exitCode).toBe(1);
      expect(result.stdout).toMatch(/PGH004/);
      // A bare `# type: ignore` silences nothing, so the error it was meant to hide is reported.
      expect(result.stdout).toMatch(/fresh\.py:3:\d+ - error: .*\n.*reportAssignmentType/);
      expect(result.stdout).toMatch(/reportIgnoreCommentWithoutRule/);
    },
    TEN_MINUTES,
  );

  it(
    "passes after init on a project with a symlinked script, and reports its debt once",
    () => {
      const dir = throwawayProject();
      write(dir, "tools/script.py", "import os\ndef run(x):\n    return x\n");
      symlinkSync("tools/script.py", join(dir, "script.py"));
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "symlinked script");

      const init = numenor(
        dir,
        ...["init", "--python", "--pattern", "hexagonal", "--package", "myapp"],
      );
      expect(init.stderr).toBe("");
      expect(init.exitCode).toBe(0);
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "adopt");

      const adopted = numenor(dir, "check");
      expect(adopted.stderr).toBe("");
      expect(adopted.exitCode).toBe(0);

      const report = numenor(dir, "baseline", "--report").stdout;
      expect(report).toMatch(/^tools\/script\.py \(\d+, also reached as script\.py\)$/m);
      expect(report).not.toMatch(/^script\.py/m);
    },
    TEN_MINUTES,
  );

  it(
    "holds the ratchet on a TypeScript project in a subfolder, with real npm tools",
    () => {
      const repo = mkdtempSync(join(tmpdir(), "numenor-e2e-ts-"));
      temps.push(repo);
      const dir = join(repo, "app");
      write(repo, ".gitignore", "node_modules/\ndist/\n");
      write(repo, "README.md", "# repo\n");
      write(
        dir,
        "package.json",
        `${JSON.stringify(
          {
            name: "myapp",
            private: true,
            type: "module",
            scripts: { test: "true", build: "tsc -p tsconfig.build.json" },
            devDependencies: { typescript: "~6.0.0" },
          },
          null,
          2,
        )}\n`,
      );
      write(
        dir,
        "tsconfig.json",
        `${JSON.stringify({ compilerOptions: { target: "es2022", module: "nodenext", strict: true, noEmit: true }, include: ["src"] }, null, 2)}\n`,
      );
      // A build config of its own, and a config file outside the tsconfig, as real projects have.
      write(
        dir,
        "tsconfig.build.json",
        `${JSON.stringify({ extends: "./tsconfig.json", compilerOptions: { noEmit: false, outDir: "dist", rootDir: "src" }, include: ["src"] }, null, 2)}\n`,
      );
      write(dir, "tool.config.ts", "export default { name: 'tool' };\n");
      // Type errors only the kit's stricter options find: the project's own build passes.
      write(
        dir,
        "src/legacy.ts",
        "export function total(items: any) {\n  return items.length\n}\nconst sizes: number[] = [1];\nexport const first: number = sizes[0];\n",
      );
      git(repo, "init", "-q", "-b", "main");
      git(repo, "config", "user.email", "t@example.com");
      git(repo, "config", "user.name", "t");
      const install = spawnSync("npm", ["install"], { cwd: dir, encoding: "utf8" });
      expect(install.status).toBe(0);
      git(repo, "add", "-A");
      git(repo, "commit", "-q", "-m", "start");

      const init = numenor(dir, "init", "--typescript", "--pattern", "hexagonal");
      expect(init.stderr).toBe("");
      expect(init.exitCode).toBe(0);
      git(repo, "add", "-A");
      git(repo, "commit", "-q", "-m", "adopt");
      git(repo, "tag", "adopted");

      const adopted = numenor(dir, "check");
      expect(adopted.stderr).toBe("");
      expect(adopted.exitCode).toBe(0);
      expect(init.stdout).toMatch(/[1-9]\d* type errors/);
      const build = spawnSync("npm", ["run", "build"], { cwd: dir, encoding: "utf8" });
      expect(build.stdout + build.stderr).not.toContain("error TS");
      expect(build.status).toBe(0);

      write(
        dir,
        "src/core/fresh.ts",
        "export const fresh:   number = 'a';\nexport const x: any = 1;\n",
      );
      const withNewViolation = numenor(dir, "check");
      expect(withNewViolation.exitCode).toBe(1);
      expect(withNewViolation.stdout).toContain("FAILED");
      rmSync(join(dir, "src/core/fresh.ts"));

      git(repo, "checkout", "-q", "-b", "feature");
      const legacy = join(dir, "src/legacy.ts");
      writeFileSync(legacy, `${readFileSync(legacy, "utf8")}export const extra: any = 1;\n`);
      const suppress = spawnSync("npx", ["eslint", ".", "--suppress-all"], {
        cwd: dir,
        encoding: "utf8",
      });
      expect(suppress.stderr).not.toContain("Error");
      write(
        dir,
        "src/core/ok.ts",
        "// eslint-disable-next-line @typescript-eslint/no-explicit-any -- payload is opaque\nexport const payload: any = 1;\n",
      );
      const grown = numenor(dir, "check");
      expect(grown.exitCode).toBe(1);
      expect(grown.stdout).toContain("lint baseline: added src/legacy.ts");
      expect(grown.stdout).toContain("suppression: added src/core/ok.ts");

      const approve = numenor(dir, "approve-loosening", "--reason", "legacy code needs it");
      expect(approve.stderr).toBe("");
      expect(approve.exitCode).toBe(0);
      git(repo, "add", "-A");
      git(repo, "commit", "-q", "-m", "approve loosening");

      const approved = numenor(dir, "check");
      expect(readFileSync(join(dir, "node_modules/.cache/numenor/check.log"), "utf8")).toContain(
        "approved in",
      );
      expect(approved.stdout).toContain("passed   loosening guard");
      expect(approved.exitCode).toBe(0);

      // Upgrade: `main` holds an older kit, whose limit of 10 parameters lets a legacy function pass.
      git(repo, "checkout", "-q", "main");
      git(repo, "merge", "-q", "--ff-only", "feature");
      const edit = (path: string, from: string, to: string) => {
        const before = readFileSync(join(dir, path), "utf8");
        expect(before).toContain(from);
        write(dir, path, before.replace(from, to));
      };
      const pin = (version: string) => `"prettier": "${version}"`;
      const { prettier } = JSON.parse(
        readFileSync(join(dir, ".numenor/versions.json"), "utf8"),
      ) as { prettier: string };
      const olderPrettier = "3.10.1";
      expect(prettier).not.toBe(olderPrettier);
      edit(
        ".numenor/eslint.config.js",
        '"max-params": ["error", 6]',
        '"max-params": ["error", 10]',
      );
      edit(".numenor/README.md", "by Númenor 0.0.0.", "by Númenor 0.0.0-older.");
      edit(".numenor/versions.json", pin(prettier), pin(olderPrettier));
      edit("package.json", pin(prettier), pin(olderPrettier));
      rmSync(join(dir, ".numenor/pages/typescript.md"));
      write(dir, ".numenor/dropped.txt", "The new kit no longer ships this file.\n");
      writeFileSync(
        legacy,
        `${readFileSync(legacy, "utf8")}export function sum(a: number, b: number, c: number, d: number, e: number, f: number, g: number): number {\n  return a + b + c + d + e + f + g;\n}\n`,
      );
      const olderInstall = spawnSync("npm", ["install"], { cwd: dir, encoding: "utf8" });
      expect(olderInstall.status).toBe(0);
      const installedPrettier = () =>
        (
          JSON.parse(readFileSync(join(dir, "node_modules/prettier/package.json"), "utf8")) as {
            version: string;
          }
        ).version;
      expect(installedPrettier()).toBe(olderPrettier);
      git(repo, "add", "-A");
      git(repo, "commit", "-q", "-m", "older kit");

      git(repo, "checkout", "-q", "-b", "upgrade");
      const upgrade = numenor(dir, "upgrade");
      expect(upgrade.stderr).toBe("");
      expect(upgrade.exitCode).toBe(0);
      for (const line of [
        ".numenor/README.md",
        ".numenor/eslint.config.js",
        ".numenor/versions.json",
        ".numenor/pages/typescript.md",
        ".numenor/dropped.txt (removed)",
        "package.json (kit devDependencies)",
      ]) {
        expect(upgrade.stdout).toContain(`  ${line}\n`);
      }
      expect(upgrade.stdout).toContain(
        "Added 1 violations the new version finds to the baselines:",
      );
      expect(upgrade.stdout).toContain("src/legacy.ts max-params");
      expect(installedPrettier()).toBe(prettier);
      git(repo, "add", "-A");
      git(repo, "commit", "-q", "-m", "upgrade");
      git(
        repo,
        ...["diff", "--exit-code", "adopted", "--"],
        ...["app/.numenor", "app/package.json", "app/package-lock.json"],
      );

      const upgraded = numenor(dir, "check");
      expect(upgraded.stderr).toBe("");
      expect(upgraded.stdout).toContain("All 11 steps passed.");
      expect(upgraded.exitCode).toBe(0);

      // Run again on the same kit, it changes nothing.
      const again = numenor(dir, "upgrade");
      expect(again.stderr).toBe("");
      expect(again.exitCode).toBe(0);
      expect(again.stdout).toContain("(none: already up to date)");
      const status = spawnSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" });
      expect(status.stdout).toBe("");
    },
    TEN_MINUTES,
  );

  it(
    "runs ESLint once with a suppressions file, failing on a new violation and a stale entry together",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "numenor-e2e-ts-eslint-"));
      temps.push(dir);
      write(dir, ".gitignore", "node_modules/\ndist/\n");
      write(
        dir,
        "package.json",
        `${JSON.stringify(
          {
            name: "myapp",
            private: true,
            type: "module",
            scripts: { test: "true" },
            devDependencies: { typescript: "~6.0.0" },
          },
          null,
          2,
        )}\n`,
      );
      write(
        dir,
        "tsconfig.json",
        `${JSON.stringify({ compilerOptions: { target: "es2022", module: "nodenext", strict: true, noEmit: true }, include: ["src"] }, null, 2)}\n`,
      );
      write(dir, "src/legacy.ts", "export const legacy: any = 1;\n");
      git(dir, "init", "-q", "-b", "main");
      git(dir, "config", "user.email", "t@example.com");
      git(dir, "config", "user.name", "t");
      const install = spawnSync("npm", ["install"], { cwd: dir, encoding: "utf8" });
      expect(install.status).toBe(0);
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "start");

      const init = numenor(dir, "init", "--typescript", "--pattern", "hexagonal");
      expect(init.stderr).toBe("");
      expect(init.exitCode).toBe(0);
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "adopt");

      const suppressionsPath = join(dir, "eslint-suppressions.json");
      const suppressionsBefore = readFileSync(suppressionsPath, "utf8");
      expect(suppressionsBefore).toContain("@typescript-eslint/no-explicit-any");

      // Fix the suppressed violation (making the baseline entry stale) and add a new violation.
      write(dir, "src/legacy.ts", "export const legacy = 1;\n");
      write(dir, "src/core/fresh.ts", "export const fresh: any = 2;\n");

      const checked = numenor(dir, "check");
      expect(checked.exitCode).toBe(1);
      expect(checked.stdout).toMatch(/FAILED {3}eslint \(/);
      expect(checked.stdout).toContain("src/core/fresh.ts");
      expect(checked.stdout).toContain("@typescript-eslint/no-explicit-any");
      expect(checked.stdout).toMatch(/FAILED {3}lint baseline has no stale entries \(/);
      expect(checked.stdout).toContain(
        "lint baseline: src/legacy.ts @typescript-eslint/no-explicit-any (no violation)",
      );
      expect(readFileSync(suppressionsPath, "utf8")).toBe(suppressionsBefore);
      expect(existsSync(join(dir, "eslint-suppressions.pruned.tmp.json"))).toBe(false);

      const log = readFileSync(join(dir, "node_modules/.cache/numenor/check.log"), "utf8");
      const eslintCommands = log.match(/^\$ npx --no-install eslint\b.*$/gm) ?? [];
      expect(eslintCommands).toEqual([
        "$ npx --no-install eslint . --prune-suppressions --suppressions-location eslint-suppressions.pruned.tmp.json",
      ]);

      // Removing the new violation and shrinking prunes the suppressions file so check passes.
      rmSync(join(dir, "src/core/fresh.ts"));
      const shrunk = numenor(dir, "baseline", "--shrink");
      expect(shrunk.exitCode).toBe(0);
      expect(shrunk.stdout).toContain(
        "lint baseline: src/legacy.ts @typescript-eslint/no-explicit-any",
      );
      const after = numenor(dir, "check");
      expect(after.exitCode).toBe(0);
    },
    TEN_MINUTES,
  );

  it(
    "holds the ratchet on a Java project (Spotless, Error Prone, NullAway, Checkstyle, ArchUnit, Surefire) on JDK 21 and Maven",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "numenor-e2e-java-"));
      temps.push(dir);
      const fixturesDir = new URL("fixtures/java/projects", import.meta.url).pathname;

      const pomXml = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
    <modelVersion>4.0.0</modelVersion>

    <parent>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-starter-parent</artifactId>
        <version>3.5.16</version>
        <relativePath/>
    </parent>

    <groupId>com.myapp</groupId>
    <artifactId>myapp</artifactId>
    <version>0.1.0-SNAPSHOT</version>
    <name>myapp</name>

    <properties>
        <java.version>21</java.version>
        <mapstruct.version>1.6.3</mapstruct.version>
        <lombok-mapstruct-binding.version>0.2.0</lombok-mapstruct-binding.version>
    </properties>

    <dependencies>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-web</artifactId>
        </dependency>
        <dependency>
            <groupId>jakarta.persistence</groupId>
            <artifactId>jakarta.persistence-api</artifactId>
        </dependency>
        <dependency>
            <groupId>org.springframework</groupId>
            <artifactId>spring-tx</artifactId>
        </dependency>
        <dependency>
            <groupId>org.jspecify</groupId>
            <artifactId>jspecify</artifactId>
            <version>1.0.1</version>
        </dependency>
        <dependency>
            <groupId>org.projectlombok</groupId>
            <artifactId>lombok</artifactId>
            <optional>true</optional>
        </dependency>
        <dependency>
            <groupId>org.mapstruct</groupId>
            <artifactId>mapstruct</artifactId>
            <version>\${mapstruct.version}</version>
        </dependency>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-test</artifactId>
            <scope>test</scope>
        </dependency>
        <dependency>
            <groupId>com.tngtech.archunit</groupId>
            <artifactId>archunit-junit5</artifactId>
            <version>1.3.0</version>
            <scope>test</scope>
        </dependency>
    </dependencies>

    <build>
        <plugins>
            <plugin>
                <groupId>org.apache.maven.plugins</groupId>
                <artifactId>maven-compiler-plugin</artifactId>
                <configuration>
                    <annotationProcessorPaths>
                        <path>
                            <groupId>org.projectlombok</groupId>
                            <artifactId>lombok</artifactId>
                            <version>\${lombok.version}</version>
                        </path>
                        <path>
                            <groupId>org.projectlombok</groupId>
                            <artifactId>lombok-mapstruct-binding</artifactId>
                            <version>\${lombok-mapstruct-binding.version}</version>
                        </path>
                        <path>
                            <groupId>org.mapstruct</groupId>
                            <artifactId>mapstruct-processor</artifactId>
                            <version>\${mapstruct.version}</version>
                        </path>
                    </annotationProcessorPaths>
                </configuration>
            </plugin>
            <plugin>
                <groupId>org.apache.maven.plugins</groupId>
                <artifactId>maven-resources-plugin</artifactId>
                <executions>
                    <execution>
                        <id>copy-generated-fixture</id>
                        <phase>generate-sources</phase>
                        <goals>
                            <goal>copy-resources</goal>
                        </goals>
                        <configuration>
                            <outputDirectory>\${project.build.directory}/generated-sources/openapi/src/main/java</outputDirectory>
                            <resources>
                                <resource>
                                    <directory>openapi-fixture</directory>
                                </resource>
                            </resources>
                        </configuration>
                    </execution>
                </executions>
            </plugin>
            <plugin>
                <groupId>org.codehaus.mojo</groupId>
                <artifactId>build-helper-maven-plugin</artifactId>
                <version>3.6.1</version>
                <executions>
                    <execution>
                        <id>add-openapi-source</id>
                        <phase>generate-sources</phase>
                        <goals>
                            <goal>add-source</goal>
                        </goals>
                        <configuration>
                            <sources>
                                <source>\${project.build.directory}/generated-sources/openapi/src/main/java</source>
                            </sources>
                        </configuration>
                    </execution>
                </executions>
            </plugin>
        </plugins>
    </build>
</project>
`;

      write(dir, ".gitignore", "target/\nnode_modules/\n");
      write(dir, "pom.xml", pomXml);
      cpSync(join(fixturesDir, "boot3-clean/src"), join(dir, "src"), { recursive: true });
      cpSync(
        join(fixturesDir, "older-archunit/src/test/java/com/myapp/ProjectArchTest.java"),
        join(dir, "src/test/java/com/myapp/ProjectArchTest.java"),
      );
      cpSync(join(fixturesDir, "boot3-violations/openapi-fixture"), join(dir, "openapi-fixture"), {
        recursive: true,
      });

      // Core class using @Component, org.slf4j, java.net.URI and java.io.Serializable — all allowed.
      write(
        dir,
        "src/main/java/com/myapp/core/CoreAllowed.java",
        `package com.myapp.core;

import java.io.Serializable;
import java.net.URI;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/** Verifies allowed core imports. */
@Component
public class CoreAllowed implements Serializable {

    private static final long serialVersionUID = 1L;
    private static final Logger LOG = LoggerFactory.getLogger(CoreAllowed.class);

    /**
     * Parses a URI identifier.
     *
     * @param raw URI string
     * @return parsed URI
     */
    public URI parse(String raw) {
        LOG.debug("Parsing {}", raw);
        return URI.create(raw);
    }
}
`,
      );

      // Adapter using File, jakarta.persistence, Spring transaction and Spring web — allowed in adapters.
      write(
        dir,
        "src/main/java/com/myapp/adapters/web/package-info.java",
        "@NullMarked\npackage com.myapp.adapters.web;\n\nimport org.jspecify.annotations.NullMarked;\n",
      );
      write(
        dir,
        "src/main/java/com/myapp/adapters/web/WebAdapter.java",
        `package com.myapp.adapters.web;

import jakarta.persistence.Entity;
import java.io.File;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.RestController;

/** Adapter allowed to touch framework and filesystem APIs. */
@Entity
@RestController
public class WebAdapter {

    @Transactional
    public boolean exists(String path) {
        return new File(path).exists();
    }
}
`,
      );

      // Legacy class outside the layers.
      write(
        dir,
        "src/main/java/com/myapp/legacy/LegacyHelper.java",
        `package com.myapp.legacy;

/** Pre-adoption legacy helper. */
public class LegacyHelper {

    public String help() {
        return "ok";
    }
}
`,
      );

      // Lombok @NonNull constructor parameter: Error Prone's StringConcatToTextBlock crashes on the
      // generated null-check unless the kit turns that check off.
      write(
        dir,
        "src/main/java/com/myapp/adapters/web/GreetingException.java",
        `package com.myapp.adapters.web;

import lombok.NonNull;

/** Exception whose constructor takes a Lombok non-null message. */
public class GreetingException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    /**
     * Creates the exception.
     *
     * @param message the message
     */
    public GreetingException(@NonNull String message) {
        super(message);
    }
}
`,
      );

      git(dir, "init", "-q", "-b", "main");
      git(dir, "config", "user.email", "t@example.com");
      git(dir, "config", "user.name", "t");
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "start");

      const init = numenor(
        dir,
        ...["init", "--java", "--pattern", "hexagonal", "--package", "com.myapp"],
      );
      expect(init.stderr).toBe("");
      expect(init.exitCode).toBe(0);
      expect(init.stdout).toContain("The check passed: all 11 steps");
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "adopt");
      git(dir, "tag", "adopted");

      const compiledArchClass = join(
        dir,
        "target/test-classes/com/myapp/NumenorArchitectureTest.class",
      );

      const clean = numenor(dir, "check");
      expect(clean.stderr).toBe("");
      expect(clean.exitCode).toBe(0);
      expect(clean.stdout).toContain("All 11 steps passed, 1 skipped.");
      const cleanLog = readFileSync(join(dir, "node_modules/.cache/numenor/check.log"), "utf8");
      expect(cleanLog).toContain("Running com.myapp.ProjectArchTest");
      expect(cleanLog).not.toContain("GreetingMapperImpl");
      expect(cleanLog).not.toContain("bad_openapi_dto");
      expect(existsSync(compiledArchClass)).toBe(false);

      // Architecture violations in core: outside world (File, IOException, JPA, tx, web), adapter, legacy, cycle.
      write(
        dir,
        "src/main/java/com/myapp/core/CoreViolations.java",
        `package com.myapp.core;

import com.myapp.adapters.memory.InMemoryGreetingRepository;
import com.myapp.legacy.LegacyHelper;
import jakarta.persistence.Entity;
import java.io.File;
import java.io.IOException;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.RestController;

/** Deliberate layer violations in core. */
@Entity
@RestController
public class CoreViolations {

    private final InMemoryGreetingRepository repo = new InMemoryGreetingRepository();
    private final LegacyHelper legacy = new LegacyHelper();

    /**
     * Triggers outside-world, adapter and legacy violations.
     *
     * @param path file path
     * @return combined status
     * @throws IOException never thrown
     */
    @Transactional
    public String probe(String path) throws IOException {
        if (path.isEmpty()) {
            throw new IOException("empty");
        }
        return new File(path).getName()
                + (repo.findByRecipient(path) == null ? "0" : "1")
                + legacy.help();
    }
}
`,
      );
      write(
        dir,
        "src/main/java/com/myapp/core/alpha/package-info.java",
        "@NullMarked\npackage com.myapp.core.alpha;\n\nimport org.jspecify.annotations.NullMarked;\n",
      );
      write(
        dir,
        "src/main/java/com/myapp/core/alpha/Alpha.java",
        `package com.myapp.core.alpha;

import com.myapp.core.beta.Beta;

/** Cycle participant A. */
public class Alpha {

    /**
     * References Beta.
     *
     * @param beta partner
     * @return class name
     */
    public String call(Beta beta) {
        return beta.getClass().getSimpleName();
    }
}
`,
      );
      write(
        dir,
        "src/main/java/com/myapp/core/beta/package-info.java",
        "@NullMarked\npackage com.myapp.core.beta;\n\nimport org.jspecify.annotations.NullMarked;\n",
      );
      write(
        dir,
        "src/main/java/com/myapp/core/beta/Beta.java",
        `package com.myapp.core.beta;

import com.myapp.core.alpha.Alpha;

/** Cycle participant B. */
public class Beta {

    /**
     * References Alpha.
     *
     * @param alpha partner
     * @return class name
     */
    public String call(Alpha alpha) {
        return alpha.getClass().getSimpleName();
    }
}
`,
      );

      const archFail = numenor(dir, "check");
      expect(archFail.exitCode).toBe(1);
      expect(archFail.stdout).toMatch(/FAILED {3}archunit \(/);
      expect(archFail.stdout).toContain("coreDoesNotDependOnOutsideWorld");
      expect(archFail.stdout).toContain("layersRespectDependencyDirection");
      expect(archFail.stdout).toContain("corePackagesAreFreeOfCycles");
      expect(archFail.stdout).toContain("coreDoesNotDependOnLegacyCode");
      expect(archFail.stdout).toContain("java.io.File");
      expect(archFail.stdout).toContain("java.io.IOException");
      expect(archFail.stdout).toContain("jakarta.persistence.Entity");
      expect(archFail.stdout).toContain("org.springframework.transaction.annotation.Transactional");
      expect(archFail.stdout).toContain("org.springframework.web.bind.annotation.RestController");
      expect(archFail.stdout).toContain("1 of 12 steps failed, 1 skipped.");
      expect(existsSync(compiledArchClass)).toBe(false);

      rmSync(join(dir, "src/main/java/com/myapp/core/CoreViolations.java"));
      rmSync(join(dir, "src/main/java/com/myapp/core/alpha"), { recursive: true, force: true });
      rmSync(join(dir, "src/main/java/com/myapp/core/beta"), { recursive: true, force: true });

      // Error Prone + NullAway diagnostics fail clean test-compile although Maven exits 0.
      write(
        dir,
        "src/main/java/com/myapp/core/CompileIssues.java",
        `package com.myapp.core;

import org.jspecify.annotations.Nullable;

/** Deliberate Error Prone and NullAway issues. */
public class CompileIssues {

    /**
     * Compares arrays by reference (Error Prone ArrayEquals).
     *
     * @param a first array
     * @param b second array
     * @return equality
     */
    public boolean same(int[] a, int[] b) {
        return a.equals(b);
    }

    /**
     * Returns nullable from non-null return type (NullAway).
     *
     * @param value nullable input
     * @return non-null result
     */
    public String unwrap(@Nullable String value) {
        return value;
    }
}
`,
      );

      const compileFail = numenor(dir, "check");
      expect(compileFail.exitCode).toBe(1);
      expect(compileFail.stdout).toContain("  clean test-compile (exit code 0:");
      expect(compileFail.stdout).toContain("ArrayEquals");
      expect(compileFail.stdout).toContain("NullAway");
      expect(compileFail.stdout).toContain("1 of 12 steps failed, 1 skipped.");
      expect(existsSync(compiledArchClass)).toBe(false);
      rmSync(join(dir, "src/main/java/com/myapp/core/CompileIssues.java"));

      // Format, Checkstyle, unmarked layer package, and module placement each fail their own step.
      write(
        dir,
        "src/main/java/com/myapp/core/BadFormat.java",
        "package com.myapp.core;\n/** Bad format. */\npublic class BadFormat{public int x(){return 1;}}\n",
      );
      write(
        dir,
        "src/main/java/com/myapp/core/unmarked/Unmarked.java",
        "package com.myapp.core.unmarked;\n\n/** Unmarked package. */\npublic class Unmarked {}\n",
      );
      write(
        dir,
        "src/main/java/com/myapp/Outside.java",
        "package com.myapp;\n\n/** Outside the layers. */\npublic class Outside {}\n",
      );

      const multiFail = numenor(dir, "check");
      expect(multiFail.exitCode).toBe(1);
      expect(multiFail.stdout).toMatch(/FAILED {3}spotless \(/);
      expect(multiFail.stdout).toMatch(/FAILED {3}checkstyle:check \(/);
      expect(multiFail.stdout).toMatch(/FAILED {3}layer packages are @NullMarked \(/);
      expect(multiFail.stdout).toContain("  src/main/java/com/myapp/core/unmarked");
      expect(multiFail.stdout).toMatch(/FAILED {3}module placement \(/);
      expect(multiFail.stdout).toContain("  src/main/java/com/myapp/Outside.java");
      expect(existsSync(compiledArchClass)).toBe(false);

      rmSync(join(dir, "src/main/java/com/myapp/core/BadFormat.java"));
      rmSync(join(dir, "src/main/java/com/myapp/core/unmarked"), { recursive: true, force: true });
      rmSync(join(dir, "src/main/java/com/myapp/Outside.java"));

      // Loosening guard: grown lint baseline and added @SuppressWarnings fail until approved.
      git(dir, "checkout", "-q", "-b", "feature");
      write(
        dir,
        "src/main/java/com/myapp/legacy/LegacyHelper.java",
        `package com.myapp.legacy;

/** Pre-adoption legacy helper. */
public class LegacyHelper {

    public String help() {
        return "ok";
    }

    public boolean same(int[] a, int[] b) {
        return a.equals(b);
    }
}
`,
      );
      write(
        dir,
        ".numenor-baseline/lint.json",
        `${JSON.stringify(
          {
            files: {
              "src/main/java/com/myapp/legacy/LegacyHelper.java": {
                "errorprone:ArrayEquals": 1,
              },
            },
          },
          null,
          2,
        )}\n`,
      );
      write(
        dir,
        "src/main/java/com/myapp/core/Suppressed.java",
        `package com.myapp.core;

/** Carries a deliberate suppression for the loosening guard. */
public class Suppressed {

    /**
     * Casts an opaque payload.
     *
     * @param value raw value
     * @return string representation
     */
    @SuppressWarnings("unchecked")
    public String label(Object value) {
        return value.toString();
    }
}
`,
      );

      const grown = numenor(dir, "check");
      expect(grown.exitCode).toBe(1);
      expect(grown.stdout).toContain(
        "lint baseline: added src/main/java/com/myapp/legacy/LegacyHelper.java errorprone:ArrayEquals",
      );
      expect(grown.stdout).toContain(
        'suppression: added src/main/java/com/myapp/core/Suppressed.java "@SuppressWarnings(\\"unchecked\\")"',
      );
      expect(grown.stdout).toContain("1 of 12 steps failed.");
      expect(existsSync(compiledArchClass)).toBe(false);

      const approve = numenor(
        dir,
        "approve-loosening",
        "--reason",
        "legacy helper and unchecked cast need approval",
      );
      expect(approve.stderr).toBe("");
      expect(approve.exitCode).toBe(0);
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "approve loosening");

      const approved = numenor(dir, "check");
      expect(approved.stderr).toBe("");
      expect(readFileSync(join(dir, "node_modules/.cache/numenor/check.log"), "utf8")).toContain(
        "approved in",
      );
      expect(approved.stdout).toContain("passed   loosening guard");
      expect(approved.stdout).toContain("All 12 steps passed.");
      expect(approved.exitCode).toBe(0);
      expect(existsSync(compiledArchClass)).toBe(false);

      // Upgrade: `main` holds an older kit, whose limit of 10 parameters lets a legacy method pass.
      git(dir, "checkout", "-q", "main");
      git(dir, "merge", "-q", "--ff-only", "feature");
      const edit = (path: string, from: string, to: string) => {
        const before = readFileSync(join(dir, path), "utf8");
        expect(before).toContain(from);
        write(dir, path, before.replace(from, to));
      };
      edit(
        ".numenor/checkstyle.xml",
        '<module name="ParameterNumber">\n            <property name="max" value="6"/>',
        '<module name="ParameterNumber">\n            <property name="max" value="10"/>',
      );
      edit(".numenor/README.md", "by Númenor 0.0.0.", "by Númenor 0.0.0-older.");
      edit("pom.xml", "<arg>10000</arg>", "<arg>5000</arg>");
      rmSync(join(dir, ".numenor/pages/java.md"));
      write(dir, ".numenor/dropped.txt", "The new kit no longer ships this file.\n");
      edit(
        "src/main/java/com/myapp/legacy/LegacyHelper.java",
        "    public boolean same(",
        `    public int total(int a, int b, int c, int d, int e, int f, int g) {
        return a + b + c + d + e + f + g;
    }

    public boolean same(`,
      );
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "older kit");

      git(dir, "checkout", "-q", "-b", "upgrade");
      const upgrade = numenor(dir, "upgrade");
      expect(upgrade.stderr).toBe("");
      expect(upgrade.exitCode).toBe(0);
      for (const line of [
        ".numenor/README.md",
        ".numenor/checkstyle.xml",
        ".numenor/pages/java.md",
        ".numenor/dropped.txt (removed)",
        "pom.xml (numenor profile)",
      ]) {
        expect(upgrade.stdout).toContain(`  ${line}\n`);
      }
      expect(upgrade.stdout).toContain(
        "Added 1 violations the new version finds to the baselines:",
      );
      expect(upgrade.stdout).toContain("LegacyHelper.java checkstyle:ParameterNumber");
      expect(existsSync(compiledArchClass)).toBe(false);
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-m", "upgrade");
      git(dir, "diff", "--exit-code", "adopted", "--", ".numenor", "pom.xml");

      const upgraded = numenor(dir, "check");
      expect(upgraded.stderr).toBe("");
      expect(upgraded.stdout).toContain("All 12 steps passed.");
      expect(upgraded.exitCode).toBe(0);
    },
    TEN_MINUTES,
  );
});
