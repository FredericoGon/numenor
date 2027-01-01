import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readJavaKit } from "../src/adapters/kit.ts";
import { generateJavaNumenorDir } from "../src/core/languages/java/kit-files.ts";
import {
  findClasspathOnlyProcessor,
  insertMarkedProfile,
  renderPomProfile,
} from "../src/core/languages/java/pom-text.ts";
import type { ProcessRunner, RunResult } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";

const FLAGS = ["init", "--java", "--pattern", "hexagonal", "--package", "com.myapp"];
const temps: string[] = [];
const repoRoot = new URL("..", import.meta.url).pathname;

const CAPTURED = JSON.parse(
  readFileSync(join(repoRoot, "test/fixtures/java/captured/java-tools.json"), "utf8"),
) as {
  archunit: { pass: RunResult };
  dependencyTree: {
    boot3: { stdout: string };
    boot4: { stdout: string };
  };
};

const MVN_VERSION_21 = [
  "Apache Maven 3.10.0 (c43a36b8d67be7e0805a411bc0898af1a51f5472)",
  "Maven home: /usr/share/java/maven",
  "Java version: 21.0.13.0.3, vendor: Arch Linux, runtime: /usr/lib/jvm/java-21-openjdk",
  "Default locale: en_US, platform encoding: UTF-8, time zone: UTC",
  'OS name: "linux", version: "6.6.0", arch: "amd64", family: "unix"',
  "",
].join("\n");

const MVN_VERSION_17 = MVN_VERSION_21.replace("21.0.13.0.3", "17.0.12");

const SIMPLE_POM = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
    <!-- project header -->
    <modelVersion>4.0.0</modelVersion>
    <groupId>com.myapp</groupId>
    <artifactId>myapp</artifactId>
    <version>0.1.0-SNAPSHOT</version>
    <dependencies>
        <dependency>
            <groupId>org.jspecify</groupId>
            <artifactId>jspecify</artifactId>
            <version>1.0.1</version>
        </dependency>
        <dependency>
            <groupId>org.junit.jupiter</groupId>
            <artifactId>junit-jupiter</artifactId>
            <version>5.12.2</version>
            <scope>test</scope>
        </dependency>
    </dependencies>
</project>
`;

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function sh(cwd: string, command: string, ...args: string[]): string {
  const run = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`${command} ${args.join(" ")}: ${run.stderr}`);
  return run.stdout;
}

function write(dir: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
}

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "numenor-init-java-"));
  temps.push(dir);
  sh(dir, "git", "init", "-q", "-b", "main");
  sh(dir, "git", "config", "user.email", "t@example.com");
  sh(dir, "git", "config", "user.name", "t");
  write(dir, files);
  sh(dir, "git", "add", "-A");
  sh(dir, "git", "commit", "-q", "--allow-empty", "-m", "start");
  return dir;
}

function project(files: Record<string, string> = {}): string {
  return repo({
    "pom.xml": SIMPLE_POM,
    "src/main/java/com/myapp/App.java": "package com.myapp;\n\npublic class App {}\n",
    ...files,
  });
}

interface FakeMavenOptions {
  readonly versionOutput?: string;
  readonly versionExitCode?: number | null;
  readonly dependencyTreeOutput?: string;
  readonly dependencyTreeExitCode?: number | null;
}

function fakeMaven(options: FakeMavenOptions = {}): { runner: ProcessRunner; calls: string[] } {
  const calls: string[] = [];
  const runner: ProcessRunner = {
    run(command, args, cwd) {
      calls.push(`${command} ${args.join(" ")} (in ${cwd})`);
      if (args.includes("--version")) {
        return {
          exitCode: options.versionExitCode === undefined ? 0 : options.versionExitCode,
          stdout: options.versionOutput ?? MVN_VERSION_21,
          stderr: "",
        };
      }
      if (args.includes("dependency:tree")) {
        return {
          exitCode:
            options.dependencyTreeExitCode === undefined ? 0 : options.dependencyTreeExitCode,
          stdout: options.dependencyTreeOutput ?? CAPTURED.dependencyTree.boot3.stdout,
          stderr: "",
        };
      }
      if (args.includes("-Dgroups=numenor-architecture")) return CAPTURED.archunit.pass;
      return { exitCode: 0, stdout: "", stderr: "" };
    },
  };
  return { runner, calls };
}

function init(cwd: string, args: readonly string[] = FLAGS, maven = fakeMaven()) {
  return main(args, { version: "0.4.0", cwd, ports: { runner: maven.runner } });
}

function status(dir: string): string {
  return sh(dir, "git", "status", "--porcelain", "--untracked-files=all");
}

function changed(dir: string): string[] {
  return status(dir)
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.slice(3))
    .sort();
}

function read(dir: string, path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

function expectRefusal(
  dir: string,
  args: readonly string[],
  reason: string | RegExp,
  maven = fakeMaven(),
) {
  const before = status(dir);
  const result = init(dir, args, maven);
  expect(result.exitCode).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toMatch(reason);
  expect(status(dir)).toBe(before);
}

/** Strips the existing active `<profiles>...</profiles>` from the tab-comments-pom fixture so it is pre-adoption. */
function preAdoptionTabCommentsPom(): string {
  const fixture = readFileSync(
    join(repoRoot, "test/fixtures/java/projects/tab-comments-pom/pom.xml"),
    "utf8",
  );
  return fixture.replace(
    /\n\t<profiles>\n\t\t<!-- numenor:start -->[\s\S]*?\n\t<\/profiles>\n/,
    "\n",
  );
}

describe("Java pom.xml text editing and kit generation", () => {
  const kit = readJavaKit();

  it("renders the profile template with all versions and Error Prone flags substituted", () => {
    const profile = renderPomProfile(kit);
    expect(profile).not.toContain("{{");
    expect(profile).toContain("<version>3.12.0</version>");
    expect(profile).toContain("<version>2.53.0</version>");
    expect(profile).toContain("<version>0.14.4</version>");
    expect(profile).toContain("<version>14.5.0</version>");
    expect(profile).toContain("<version>1.5.1</version>");
    expect(profile).toContain("<arg>-XDaddTypeAnnotationsToSymbol=true</arg>");
    expect(profile).toContain("-XepAllErrorsAsWarnings");
    expect(profile).toContain("-Xep:StringConcatToTextBlock:OFF");
    expect(profile).toContain("<arg>-Xmaxwarns</arg>");
    expect(profile).toContain("<arg>10000</arg>");
  });

  it("inserts the marked profile in four-space style and leaves comments untouched", () => {
    const edited = insertMarkedProfile(SIMPLE_POM, renderPomProfile(kit));
    expect(edited).toContain("    <!-- project header -->\n");
    expect(edited).toContain("    <profiles>\n        <!-- numenor:start -->\n");
    expect(edited).toContain("        <profile>\n            <id>numenor</id>\n");
    expect(edited).toContain("        <!-- numenor:end -->\n    </profiles>\n</project>");
  });

  it("inserts the marked profile in tab style outside a commented-out <profiles> block", () => {
    const original = preAdoptionTabCommentsPom();
    const edited = insertMarkedProfile(original, renderPomProfile(kit));

    const commentedProfiles = [
      "\t<!-- Commented-out profiles block (must NOT be matched as real <profiles>!)",
      "\t<profiles>",
      "\t\t<profile><id>old</id></profile>",
      "\t</profiles>",
      "\t-->",
    ].join("\n");
    expect(edited).toContain(commentedProfiles);
    expect(edited).toContain("<!-- Leading comment before project -->");
    expect(edited).toContain("\t<!-- Comment inside project before modelVersion -->");
    expect(edited).toContain("\t\t<relativePath/> <!-- lookup parent from repository -->");
    expect(edited).toContain("\t<!-- Trailing comment before closing project tag -->");
    expect(edited).toContain("<!-- Comment after </project> -->");

    const commentEnd = edited.indexOf("-->", edited.indexOf("Commented-out profiles block"));
    const markerStart = edited.indexOf("<!-- numenor:start -->");
    expect(markerStart).toBeGreaterThan(commentEnd);
    expect(edited).toContain("\t<profiles>\n\t\t<!-- numenor:start -->\n\t\t<profile>\n");
    expect(edited).toContain("\t\t\t<id>numenor</id>\n");
    expect(edited).toContain("\t\t<!-- numenor:end -->\n\t</profiles>\n");
  });

  it("appends inside an existing active <profiles> block without disturbing other profiles", () => {
    const withProfiles = SIMPLE_POM.replace(
      "</project>",
      `    <profiles>
        <!-- existing dev profile -->
        <profile>
            <id>dev</id>
        </profile>
    </profiles>
</project>`,
    );
    const edited = insertMarkedProfile(withProfiles, renderPomProfile(kit));
    expect(edited.match(/<profiles>/g)).toHaveLength(1);
    expect(edited).toContain("<!-- existing dev profile -->");
    expect(edited).toContain("<id>dev</id>");
    expect(edited).toContain("        </profile>\n        <!-- numenor:start -->\n");
    expect(edited).toContain("        <!-- numenor:end -->\n    </profiles>");
  });

  it("expands a self-closing <profiles /> tag with whitespace and handles inline </project>", () => {
    const withSelfClosing = SIMPLE_POM.replace("</project>", "    <profiles />\n</project>");
    const expanded = insertMarkedProfile(withSelfClosing, renderPomProfile(kit));
    expect(expanded).toContain("    <profiles>\n        <!-- numenor:start -->\n");
    expect(expanded).toContain("        <!-- numenor:end -->\n    </profiles>\n</project>");

    const inlineClose = "<project><modelVersion>4.0.0</modelVersion></project>\n";
    const inserted = insertMarkedProfile(inlineClose, renderPomProfile(kit));
    expect(inserted).toMatch(
      /^<project><modelVersion>4\.0\.0<\/modelVersion>\n {4}<profiles>\n[\s\S]*\n {4}<\/profiles>\n<\/project>\n$/,
    );
  });

  describe("with a plugin that has a <profiles> setting of its own", () => {
    const pluginBuild = `    <build>
        <plugins>
            <plugin>
                <groupId>org.springframework.boot</groupId>
                <artifactId>spring-boot-maven-plugin</artifactId>
                <configuration>
                    <profiles>
                        <profile>local</profile>
                    </profiles>
                </configuration>
            </plugin>
        </plugins>
    </build>
`;

    it("adds the project's own <profiles> and leaves the plugin's alone", () => {
      const pom = SIMPLE_POM.replace("</project>", `${pluginBuild}</project>`);
      const edited = insertMarkedProfile(pom, renderPomProfile(kit));
      expect(edited).toContain(`${pluginBuild}    <profiles>\n        <!-- numenor:start -->\n`);
      expect(edited).toContain("        <!-- numenor:end -->\n    </profiles>\n</project>");
    });

    it("uses the project's existing <profiles>, before or after <build>", () => {
      const own = "    <profiles>\n        <profile><id>dev</id></profile>\n    </profiles>\n";
      for (const blocks of [own + pluginBuild, pluginBuild + own]) {
        const pom = SIMPLE_POM.replace("</project>", `${blocks}</project>`);
        const edited = insertMarkedProfile(pom, renderPomProfile(kit));
        expect(edited).toContain(pluginBuild);
        expect(edited).toContain("<id>dev</id></profile>\n        <!-- numenor:start -->\n");
        expect(edited).toContain("        <!-- numenor:end -->\n    </profiles>\n");
      }
    });

    it("expands the project's self-closing <profiles/>", () => {
      const pom = SIMPLE_POM.replace("</project>", `${pluginBuild}    <profiles/>\n</project>`);
      const edited = insertMarkedProfile(pom, renderPomProfile(kit));
      expect(edited).toContain(`${pluginBuild}    <profiles>\n        <!-- numenor:start -->\n`);
    });
  });

  it("detects Lombok or MapStruct processor in dependencies without <annotationProcessorPaths>", () => {
    const withLombok = SIMPLE_POM.replace(
      "</dependencies>",
      `        <dependency>
            <groupId>org.projectlombok</groupId>
            <artifactId>lombok</artifactId>
            <optional>true</optional>
        </dependency>
    </dependencies>`,
    );
    expect(findClasspathOnlyProcessor(withLombok)).toContain("Lombok");

    const withProcessorPaths = withLombok.replace(
      "</project>",
      `    <build><plugins><plugin><configuration><annotationProcessorPaths>
        <path><groupId>org.projectlombok</groupId><artifactId>lombok</artifactId></path>
    </annotationProcessorPaths></configuration></plugin></plugins></build>
</project>`,
    );
    expect(findClasspathOnlyProcessor(withProcessorPaths)).toBeUndefined();

    const withMapstructProcessor = SIMPLE_POM.replace(
      "</dependencies>",
      `        <dependency>
            <groupId>org.mapstruct</groupId>
            <artifactId>mapstruct-processor</artifactId>
            <version>1.6.3</version>
        </dependency>
    </dependencies>`,
    );
    expect(findClasspathOnlyProcessor(withMapstructProcessor)).toContain("MapStruct");
  });

  it("generates .numenor/ purely from kit version and settings with all five ArchUnit rules", () => {
    const settings = {
      version: 1 as const,
      language: "java" as const,
      pattern: "hexagonal" as const,
      package: "com.example.orders",
      buildTool: "maven" as const,
      baseBranch: "main",
      legacyModules: [],
    };
    const files = generateJavaNumenorDir("0.4.0", kit, settings);
    expect(Object.keys(files).sort()).toEqual([
      ".numenor/README.md",
      ".numenor/arch-test/com/example/orders/NumenorArchitectureTest.java",
      ".numenor/checkstyle.xml",
      ".numenor/error-prone.args",
      ".numenor/pages/architecture/hexagonal.md",
      ".numenor/pages/java.md",
      ".numenor/pages/principles.md",
      ".numenor/versions.json",
    ]);
    expect(files[".numenor/README.md"]).toContain("This folder is managed by Númenor 0.4.0.");
    expect(files[".numenor/checkstyle.xml"]).toContain("BeforeExecutionExclusionFileFilter");
    expect(files[".numenor/checkstyle.xml"]).not.toContain("{{");
    const exempt = /name="files" value="([^"]+)"/.exec(files[".numenor/checkstyle.xml"] ?? "")?.[1];
    const exemptFromMethodJavadoc = new RegExp(exempt ?? "missing");
    const main = "/work/src/main/java/com/example/orders";
    expect(`${main}/core/Port.java`).not.toMatch(exemptFromMethodJavadoc);
    expect(`${main}/core/sub/Port.java`).not.toMatch(exemptFromMethodJavadoc);
    expect(`${main}/core/Port.java`.replaceAll("/", "\\")).not.toMatch(exemptFromMethodJavadoc);
    expect(`${main}/adapters/web/Api.java`).toMatch(exemptFromMethodJavadoc);
    expect(`${main}/legacy/core/Old.java`).toMatch(exemptFromMethodJavadoc);
    expect(files[".numenor/error-prone.args"]).toContain("-XDaddTypeAnnotationsToSymbol=true");
    expect(files[".numenor/error-prone.args"]).toContain("-XepAllErrorsAsWarnings");
    expect(files[".numenor/error-prone.args"]).toContain("-Xmaxwarns\n10000");

    const arch = files[".numenor/arch-test/com/example/orders/NumenorArchitectureTest.java"] ?? "";
    expect(arch).toContain("package com.example.orders;");
    expect(arch).toContain('@Tag("numenor-architecture")');
    expect(arch).toContain("DO_NOT_INCLUDE_TESTS");
    expect(arch).toContain("layersRespectDependencyDirection");
    expect(arch).toContain("coreDoesNotDependOnOutsideWorld");
    expect(arch).toContain("adaptersDoNotDependOnEachOther");
    expect(arch).toContain("noClassesDirectlyInAdaptersPackage");
    expect(arch).toContain("corePackagesAreFreeOfCycles");
    expect(arch).toContain("coreDoesNotDependOnLegacyCode");
    expect(arch).toContain("URI.class");
    expect(arch).toContain("Serializable.class");
    // Every @Test rule allows empty layers
    const testCount = arch.match(/@Test/g)?.length ?? 0;
    const allowEmptyCount = arch.match(/\.allowEmptyShould\(true\)/g)?.length ?? 0;
    expect(testCount).toBe(6);
    expect(allowEmptyCount).toBe(testCount);
  });
});

describe("numenor init --java on a clean project", () => {
  it("writes the expected files and git status shows only those", () => {
    const dir = project();
    const maven = fakeMaven();

    const result = init(dir, FLAGS, maven);

    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    expect(changed(dir)).toEqual([
      ".numenor/README.md",
      ".numenor/arch-test/com/myapp/NumenorArchitectureTest.java",
      ".numenor/checkstyle.xml",
      ".numenor/error-prone.args",
      ".numenor/pages/architecture/hexagonal.md",
      ".numenor/pages/java.md",
      ".numenor/pages/principles.md",
      ".numenor/versions.json",
      "CLAUDE.md",
      "docs/adr/0001-adopt-numenor.md",
      "docs/coding-standards.md",
      "numenor.json",
      "package.json",
      "pom.xml",
      "src/main/java/com/myapp/adapters/package-info.java",
      "src/main/java/com/myapp/core/package-info.java",
      "src/main/java/com/myapp/entrypoints/package-info.java",
    ]);
    expect(JSON.parse(read(dir, "numenor.json"))).toEqual({
      version: 1,
      language: "java",
      pattern: "hexagonal",
      package: "com.myapp",
      buildTool: "maven",
      baseBranch: "main",
      legacyModules: ["src/main/java/com/myapp/App.java"],
    });
    expect(JSON.parse(read(dir, "package.json"))).toEqual({
      private: true,
      scripts: { check: "numenor check" },
    });
    expect(read(dir, "src/main/java/com/myapp/core/package-info.java")).toBe(
      "@NullMarked\npackage com.myapp.core;\n\nimport org.jspecify.annotations.NullMarked;\n",
    );
    expect(read(dir, "src/main/java/com/myapp/adapters/package-info.java")).toBe(
      "@NullMarked\npackage com.myapp.adapters;\n\nimport org.jspecify.annotations.NullMarked;\n",
    );
    expect(read(dir, "src/main/java/com/myapp/entrypoints/package-info.java")).toBe(
      "@NullMarked\npackage com.myapp.entrypoints;\n\nimport org.jspecify.annotations.NullMarked;\n",
    );
    expect(maven.calls).toHaveLength(10);
    expect(maven.calls[0]).toMatch(/^mvn --version /);
    expect(maven.calls[1]).toMatch(
      /^mvn -B -ntp dependency:tree -Dincludes=org\.junit\.jupiter:\*,org\.jspecify:\* /,
    );
    expect(maven.calls[2]).toMatch(/^mvn -B -ntp -Pnumenor spotless:apply /);
    expect(maven.calls[2]).not.toContain(`(in ${dir})`);
    expect(maven.calls[3]).toMatch(/^mvn -B -ntp -Pnumenor clean test-compile /);
    expect(maven.calls[4]).toMatch(/^mvn -B -ntp -Pnumenor checkstyle:check /);
    expect(maven.calls[5]).toMatch(/^mvn -B -ntp -Pnumenor spotless:apply /);
    expect(maven.calls[6]).toMatch(/^mvn -B -ntp -Pnumenor clean test-compile /);
    expect(maven.calls[7]).toMatch(/^mvn -B -ntp -Pnumenor checkstyle:check /);
    expect(maven.calls[8]).toMatch(/^mvn -B -ntp -Pnumenor test -Dgroups=numenor-architecture /);
    expect(maven.calls[9]).toMatch(
      /^mvn -B -ntp -Pnumenor test -DexcludedGroups=numenor-architecture /,
    );
    expect(result.stdout).toContain("Baselines: 0 lint violations, 0 unformatted files.");
    expect(result.stdout).toContain("The check passed: all 11 steps");

    const [created = "", edited = ""] = result.stdout
      .split("Created:\n")[1]
      ?.split("Edited (already in the repository):\n") ?? [""];
    expect(created).toContain("  numenor.json\n");
    expect(created).toContain("  CLAUDE.md\n");
    expect(created).not.toContain("pom.xml");
    expect(edited.split("\n\n")[0]).toBe("  pom.xml");
    expect(created).toContain("  package.json\n");
  });

  it("lists an existing CLAUDE.md under Edited", () => {
    const dir = project({ "CLAUDE.md": "# Notes\n" });

    const result = init(dir, FLAGS, fakeMaven());

    const edited = result.stdout.split("Edited (already in the repository):\n")[1] ?? "";
    expect(edited.split("\n\n")[0]).toContain("  CLAUDE.md");
    expect(result.stdout.split("Edited")[0]).not.toContain("CLAUDE.md");
  });

  it("records --base-branch in numenor.json and omits classes already inside the layers from legacyModules", () => {
    const dir = project({
      "src/main/java/com/myapp/core/Order.java":
        "package com.myapp.core;\npublic record Order() {}\n",
      "src/main/java/com/myapp/legacy/Old.java": "package com.myapp.legacy;\npublic class Old {}\n",
    });

    const result = init(dir, [...FLAGS, "--base-branch", "develop"]);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(read(dir, "numenor.json"))).toEqual({
      version: 1,
      language: "java",
      pattern: "hexagonal",
      package: "com.myapp",
      buildTool: "maven",
      baseBranch: "develop",
      legacyModules: [
        "src/main/java/com/myapp/App.java",
        "src/main/java/com/myapp/legacy/Old.java",
      ],
    });
  });

  it.each([
    [
      "+-",
      [
        "[INFO] +- org.jspecify:jspecify:jar:1.0.1:compile",
        "[INFO] \\- org.springframework.boot:spring-boot-starter-test:jar:4.2.0:test",
        "[INFO]    \\- org.junit.jupiter:junit-jupiter:jar:6.1.3:test",
      ],
    ],
    [
      "\\- with Maven color enabled",
      [
        "[INFO] +- org.springframework.boot:spring-boot-starter-test:jar:4.2.0:test",
        "[INFO] |  \\- org.junit.jupiter:junit-jupiter:jar:6.1.3:test",
        "[\u001b[34;1mINFO\u001b[0m] \\- org.jspecify:jspecify:jar:1.0.1:provided",
      ],
    ],
  ])("accepts direct JSpecify (%s) with transitive JUnit 6 and uses ./mvnw", (_branch, entries) => {
    const dir = project({ mvnw: "#!/bin/sh\n" });
    const maven = fakeMaven({
      dependencyTreeOutput: ["[INFO] com.myapp:myapp:jar:0.1.0-SNAPSHOT", ...entries].join("\n"),
    });

    const result = init(dir, FLAGS, maven);

    expect(result.exitCode).toBe(0);
    expect(maven.calls[0]).toMatch(/^\.\/mvnw --version /);
    expect(maven.calls[1]).toMatch(
      /^\.\/mvnw -B -ntp dependency:tree -Dincludes=org\.junit\.jupiter:\*,org\.jspecify:\* /,
    );
  });

  it("accepts a tab-indented pom with a commented-out <profiles> block and keeps every comment", () => {
    const originalPom = preAdoptionTabCommentsPom();
    const dir = project({ "pom.xml": originalPom });

    const result = init(dir, FLAGS);

    expect(result.exitCode).toBe(0);
    const updated = read(dir, "pom.xml");
    expect(updated).toContain("\t<!-- Commented-out profiles block");
    expect(updated).toContain("\t<profiles>\n\t\t<!-- numenor:start -->\n\t\t<profile>\n");
    expect(updated).toContain("<!-- Comment after </project> -->");
  });

  it("accepts the kit's own uncommitted install in package.json and package-lock.json", () => {
    const dir = project({
      "package.json": `${JSON.stringify({ private: true }, null, 2)}\n`,
      "package-lock.json": '{"lockfileVersion": 3}\n',
    });
    write(dir, {
      "package.json": `${JSON.stringify(
        { private: true, devDependencies: { "@fredericogon/numenor": "0.4.0" } },
        null,
        2,
      )}\n`,
      "package-lock.json": '{"lockfileVersion": 3, "packages": {}}\n',
    });

    const result = init(dir, FLAGS);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(read(dir, "package.json"))).toEqual({
      private: true,
      devDependencies: { "@fredericogon/numenor": "0.4.0" },
      scripts: { check: "numenor check" },
    });
  });

  it("runs the check at the end of init and warns with causes when a step fails", () => {
    const dir = project();
    const failingRunner: ProcessRunner = {
      run(_command, args) {
        if (args.includes("--version")) {
          return { exitCode: 0, stdout: MVN_VERSION_21, stderr: "" };
        }
        if (args.includes("dependency:tree")) {
          return { exitCode: 0, stdout: CAPTURED.dependencyTree.boot3.stdout, stderr: "" };
        }
        if (args.includes("-Dgroups=numenor-architecture")) {
          return CAPTURED.archunit.pass;
        }
        if (args.includes("-DexcludedGroups=numenor-architecture")) {
          return { exitCode: 1, stdout: "", stderr: "" };
        }
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    };
    const result = main(FLAGS, { version: "0.4.0", cwd: dir, ports: { runner: failingRunner } });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("WARNING: the check fails right after adoption");
    expect(result.stdout).toContain("mvn test (exit code 1)");
    expect(result.stdout).toContain("test suite failed");
    expect(result.stdout).toContain(
      "see node_modules/.cache/numenor/check.log for the full output",
    );
  });

  it("leaves nothing under node_modules/ untracked when .gitignore does not list it", () => {
    const dir = project();

    const result = init(dir);

    expect(result.exitCode).toBe(0);
    expect(read(dir, "node_modules/.cache/numenor/check.log")).toContain("mvn");
    expect(read(dir, "node_modules/.cache/numenor/.gitignore")).toBe("*\n");
    expect(status(dir)).not.toContain("node_modules/");
    expect(result.stdout).not.toContain("node_modules/.cache/numenor/.gitignore");
    expect(result.stdout).not.toContain("Warning:");
  });

  it("prints the check step lines before the summary and writes the check log", () => {
    const dir = project();
    const base = fakeMaven();
    const runner: ProcessRunner = {
      run(command, args, cwd) {
        if (args.includes("checkstyle:check")) {
          return { exitCode: 0, stdout: "[INFO] checkstyle passed\n", stderr: "" };
        }
        return base.runner.run(command, args, cwd);
      },
    };

    const result = main(FLAGS, {
      version: "0.4.0",
      cwd: dir,
      ports: { runner, clock: { now: () => 0 } },
    });

    expect(result.exitCode).toBe(0);
    const checkSection = [
      "passed   .numenor/ is up to date (0.0 s)",
      "passed   spotless (0.0 s)",
      "passed   clean test-compile (0.0 s)",
      "passed   checkstyle:check (0.0 s)",
      "passed   archunit (0.0 s)",
      "passed   mvn test (0.0 s)",
      "passed   layer packages are @NullMarked (0.0 s)",
      "passed   lint baseline has no stale entries (0.0 s)",
      "passed   format baseline has no stale entries (0.0 s)",
      "passed   type baseline has no stale entries (0.0 s)",
      "passed   module placement (0.0 s)",
      'skipped  loosening guard (on base branch "main")',
      "",
      "Finished in 0.0 s.",
      "All 11 steps passed, 1 skipped.",
      "Full output: node_modules/.cache/numenor/check.log",
      "",
      "Númenor adopted (Java).",
    ].join("\n");
    expect(result.stdout.startsWith(checkSection)).toBe(true);
    expect(result.stdout).not.toContain("[INFO] checkstyle passed");

    const log = read(dir, "node_modules/.cache/numenor/check.log");
    expect(log).toContain("[INFO] checkstyle passed\n");
    expect(log).toContain("All 11 steps passed, 1 skipped.\n");
  });

  it("works in a repository subfolder and leaves existing layer package-info.java alone", () => {
    const customInfo =
      "// custom header\n@NullMarked\npackage com.myapp.core;\n\nimport org.jspecify.annotations.NullMarked;\n";
    const dir = repo({
      "README.md": "monorepo\n",
      "service/pom.xml": SIMPLE_POM,
      "service/src/main/java/com/myapp/core/package-info.java": customInfo,
      "service/src/main/java/com/myapp/Old.java": "package com.myapp;\npublic class Old {}\n",
    });
    const serviceDir = join(dir, "service");

    const result = init(serviceDir, FLAGS);
    expect(result.exitCode).toBe(0);
    expect(read(dir, "CLAUDE.md")).toContain("`service/docs/coding-standards.md`");
    expect(read(serviceDir, "docs/coding-standards.md")).toContain("../.numenor/pages/java.md");
    expect(read(serviceDir, "src/main/java/com/myapp/core/package-info.java")).toBe(customInfo);
    expect(JSON.parse(read(serviceDir, "numenor.json"))).toMatchObject({
      language: "java",
      package: "com.myapp",
      legacyModules: ["src/main/java/com/myapp/Old.java"],
    });
    const expectedLog = join(realpathSync(serviceDir), "node_modules/.cache/numenor/check.log");
    expect(isAbsolute(expectedLog)).toBe(true);
    expect(result.stdout).toContain(`Full output: ${expectedLog}\n`);
    expect(existsSync(expectedLog)).toBe(true);
  });

  it("prints the absolute check log path when init's check fails in a subfolder", () => {
    const dir = repo({
      "README.md": "monorepo\n",
      "service/pom.xml": SIMPLE_POM,
      "service/src/main/java/com/myapp/App.java": "package com.myapp;\npublic class App {}\n",
    });
    const serviceDir = join(dir, "service");
    const base = fakeMaven();
    const runner: ProcessRunner = {
      run(command, args, cwd) {
        if (args.includes("-DexcludedGroups=numenor-architecture")) {
          return { exitCode: 1, stdout: "test failure\n", stderr: "" };
        }
        return base.runner.run(command, args, cwd);
      },
    };
    const result = main(FLAGS, { version: "0.4.0", cwd: serviceDir, ports: { runner } });
    const expectedLog = join(realpathSync(serviceDir), "node_modules/.cache/numenor/check.log");

    expect(result.exitCode).toBe(0);
    expect(isAbsolute(expectedLog)).toBe(true);
    expect(result.stdout).toContain(`Full output: ${expectedLog}\n`);
    expect(result.stdout).toContain(`see ${expectedLog} for the full output.`);
    expect(existsSync(expectedLog)).toBe(true);
    expect(readFileSync(expectedLog, "utf8")).toContain("test failure");
  });

  it("ignores commented-out <modules> and accepts org.mapstruct:mapstruct runtime dependency without annotationProcessorPaths", () => {
    const pom = SIMPLE_POM.replace(
      "</dependencies>",
      `        <dependency>
            <groupId>org.mapstruct</groupId>
            <artifactId>mapstruct</artifactId>
            <version>1.6.3</version>
        </dependency>
    </dependencies>
    <!-- <modules><module>ignored</module></modules> -->`,
    );
    const dir = project({ "pom.xml": pom });
    expect(init(dir, FLAGS).exitCode).toBe(0);
  });

  it("leaves a custom package.json check script alone and notes it", () => {
    const dir = project({
      "package.json": `${JSON.stringify({ private: true, scripts: { check: "custom" } }, null, 2)}\n`,
    });
    const result = init(dir, FLAGS);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(read(dir, "package.json"))).toEqual({
      private: true,
      scripts: { check: "custom" },
    });
    expect(result.stdout).toContain('package.json "check" script');
  });
});

describe("numenor init --java refusals", () => {
  it("refuses outside a git repository", () => {
    const dir = mkdtempSync(join(tmpdir(), "numenor-no-git-"));
    temps.push(dir);
    write(dir, { "pom.xml": SIMPLE_POM });
    const result = init(dir, FLAGS);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("not inside a git repository");
  });

  it("refuses uncommitted changes to tracked files other than the kit install", () => {
    const dir = project();
    write(dir, { "src/main/java/com/myapp/App.java": "package com.myapp;\n// dirty\n" });
    expectRefusal(dir, FLAGS, /uncommitted changes/);
  });

  it("refuses missing or invalid flags", () => {
    const dir = project();
    expectRefusal(dir, ["init", "--java", "--pattern", "hexagonal"], /--package/);
    expectRefusal(dir, ["init", "--java", "--package", "com.myapp"], /--pattern/);
    expectRefusal(
      dir,
      ["init", "--java", "--pattern", "hexagonal", "--package", "com.my-app"],
      /valid Java package/,
    );
    expectRefusal(
      dir,
      ["init", "--java", "--pattern", "hexagonal", "--package", "com._"],
      /valid Java package/,
    );
    expectRefusal(dir, [...FLAGS, "--base-branch", ""], /--base-branch/);
    expectRefusal(dir, ["init", "--java", "--python"], /cannot be used together/);
  });

  it("refuses when numenor.json already exists", () => {
    const dir = project({ "numenor.json": "{}\n" });
    expectRefusal(dir, FLAGS, /already adopted/);
  });

  it("refuses when pom.xml is missing", () => {
    const dir = repo({ "README.md": "hi\n" });
    expectRefusal(dir, FLAGS, /no pom\.xml/);
  });

  it("refuses a multi-module pom", () => {
    const multi = SIMPLE_POM.replace(
      "</project>",
      "    <modules>\n        <module>api</module>\n    </modules>\n</project>",
    );
    const dir = project({ "pom.xml": multi });
    expectRefusal(dir, FLAGS, /multi-module|<modules>/i);
  });

  it("refuses a pom where the marked region cannot be placed", () => {
    const dir = project({ "pom.xml": "<project><modelVersion>4.0.0</modelVersion>\n" });
    expectRefusal(dir, FLAGS, /<\/project>/);
  });

  it("refuses when mvn is missing and there is no mvnw", () => {
    const dir = project();
    expectRefusal(dir, FLAGS, /mvn/i, fakeMaven({ versionExitCode: null }));
  });

  it("refuses a build JDK below 21 and names Error Prone's requirement", () => {
    const dir = project();
    expectRefusal(
      dir,
      FLAGS,
      /Error Prone[\s\S]*21|21[\s\S]*Error Prone/,
      fakeMaven({ versionOutput: MVN_VERSION_17 }),
    );
  });

  it("refuses when JUnit Jupiter is missing from dependencies", () => {
    const dir = project();
    const onlyJspecify =
      "[INFO] com.myapp:myapp:jar:0.1.0\n[INFO] \\- org.jspecify:jspecify:jar:1.0.1:compile\n";
    expectRefusal(dir, FLAGS, /JUnit Jupiter/, fakeMaven({ dependencyTreeOutput: onlyJspecify }));
  });

  it("refuses when JSpecify is missing or only in test scope, printing the 1.0.1 dependency", () => {
    const dir = project();
    const noJspecify =
      "[INFO] com.myapp:myapp:jar:0.1.0\n[INFO] \\- org.junit.jupiter:junit-jupiter-api:jar:5.12.2:test\n";
    expectRefusal(
      dir,
      FLAGS,
      /<groupId>org\.jspecify<\/groupId>[\s\S]*<artifactId>jspecify<\/artifactId>[\s\S]*<version>1\.0\.1<\/version>/,
      fakeMaven({ dependencyTreeOutput: noJspecify }),
    );

    const testOnlyJspecify = `${noJspecify}[INFO] +- org.jspecify:jspecify:jar:1.0.1:test\n`;
    expectRefusal(
      dir,
      FLAGS,
      /<version>1\.0\.1<\/version>/,
      fakeMaven({ dependencyTreeOutput: testOnlyJspecify }),
    );
  });

  it("refuses a transitive-only JSpecify and prints the direct dependency to add", () => {
    const pom = read(repoRoot, "test/fixtures/java/projects/boot4-junit6/pom.xml").replace(
      /\n {4}<profiles>\n {8}<!-- numenor:start -->[\s\S]*?\n {4}<\/profiles>\n/,
      "\n",
    );
    const dir = project({ "pom.xml": pom });
    expectRefusal(
      dir,
      FLAGS,
      /must be a direct dependency[\s\S]*gets it only through another library[\s\S]*pom\.xml[\s\S]*<dependency>\s*<groupId>org\.jspecify<\/groupId>\s*<artifactId>jspecify<\/artifactId>\s*<version>1\.0\.1<\/version>\s*<\/dependency>/,
      fakeMaven({ dependencyTreeOutput: CAPTURED.dependencyTree.boot4.stdout }),
    );
    expect(existsSync(join(dir, "node_modules"))).toBe(false);
  });

  it("refuses Lombok only in <dependencies> and accepts it in <annotationProcessorPaths>", () => {
    const lombokOnly = SIMPLE_POM.replace(
      "</dependencies>",
      `        <dependency>
            <groupId>org.projectlombok</groupId>
            <artifactId>lombok</artifactId>
            <optional>true</optional>
        </dependency>
    </dependencies>`,
    );
    const refusedDir = project({ "pom.xml": lombokOnly });
    expectRefusal(refusedDir, FLAGS, /annotationProcessorPaths/);

    const lombokConfigured = lombokOnly.replace(
      "</project>",
      `    <build>
        <plugins>
            <plugin>
                <groupId>org.apache.maven.plugins</groupId>
                <artifactId>maven-compiler-plugin</artifactId>
                <configuration>
                    <annotationProcessorPaths>
                        <path>
                            <groupId>org.projectlombok</groupId>
                            <artifactId>lombok</artifactId>
                            <version>1.18.38</version>
                        </path>
                    </annotationProcessorPaths>
                </configuration>
            </plugin>
        </plugins>
    </build>
</project>`,
    );
    const acceptedDir = project({ "pom.xml": lombokConfigured });
    expect(init(acceptedDir, FLAGS).exitCode).toBe(0);
  });

  it("refuses MapStruct processor only in <dependencies> and accepts it in <annotationProcessorPaths>", () => {
    const mapstructOnly = SIMPLE_POM.replace(
      "</dependencies>",
      `        <dependency>
            <groupId>org.mapstruct</groupId>
            <artifactId>mapstruct-processor</artifactId>
            <version>1.6.3</version>
        </dependency>
    </dependencies>`,
    );
    const refusedDir = project({ "pom.xml": mapstructOnly });
    expectRefusal(refusedDir, FLAGS, /annotationProcessorPaths/);

    const configured = mapstructOnly.replace(
      "</project>",
      `    <build><plugins><plugin><configuration><annotationProcessorPaths>
        <path><groupId>org.mapstruct</groupId><artifactId>mapstruct-processor</artifactId><version>1.6.3</version></path>
    </annotationProcessorPaths></configuration></plugin></plugins></build>
</project>`,
    );
    expect(init(project({ "pom.xml": configured }), FLAGS).exitCode).toBe(0);
  });

  it("refuses JDK 8 (1.8.x) and accepts JDK 25", () => {
    const dir = project();
    expectRefusal(
      dir,
      FLAGS,
      /Error Prone/,
      fakeMaven({ versionOutput: MVN_VERSION_21.replace("21.0.13.0.3", "1.8.0_402") }),
    );
    expect(
      init(
        dir,
        FLAGS,
        fakeMaven({ versionOutput: MVN_VERSION_21.replace("21.0.13.0.3", "25.0.1") }),
      ).exitCode,
    ).toBe(0);
  });

  it("refuses malformed or already-marked pom.xml structures", () => {
    const unclosedProfiles = SIMPLE_POM.replace("</project>", "    <profiles>\n</project>");
    expectRefusal(project({ "pom.xml": unclosedProfiles }), FLAGS, /<profiles>/);

    const alreadyMarked = SIMPLE_POM.replace(
      "</project>",
      "    <!-- numenor:start -->\n</project>",
    );
    expectRefusal(project({ "pom.xml": alreadyMarked }), FLAGS, /marker/);
  });
});

describe("numenor init --java guidance, pages and ADR", () => {
  it("copies the principles, Java and hexagonal pages and no Python or TypeScript page", () => {
    const dir = project();
    const result = init(dir);
    expect(result.exitCode).toBe(0);

    for (const page of ["principles.md", "java.md", "architecture/hexagonal.md"]) {
      expect(read(dir, `.numenor/pages/${page}`)).toBe(read(repoRoot, `kit/pages/${page}`));
    }
    expect(() => read(dir, ".numenor/pages/python.md")).toThrow();
    expect(() => read(dir, ".numenor/pages/typescript.md")).toThrow();
  });

  it("links the Java pages from the standards page and adds the guidance section", () => {
    const dir = project();
    const result = init(dir);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toContain("Not available yet");

    const standards = read(dir, "docs/coding-standards.md");
    expect(standards).toContain("../.numenor/pages/principles.md");
    expect(standards).toContain("../.numenor/pages/java.md");
    expect(standards).toContain("../.numenor/pages/architecture/hexagonal.md");
    expect(standards).not.toContain("python.md");
    expect(standards).not.toContain("typescript.md");
    expect(read(dir, "CLAUDE.md")).toContain("`docs/coding-standards.md`");
  });

  it("writes an adoption ADR that names the Java tools and base package", () => {
    const dir = project();
    init(dir);

    const adr = read(dir, "docs/adr/0001-adopt-numenor.md");
    for (const tool of ["Spotless", "Error Prone", "NullAway", "Checkstyle", "ArchUnit"]) {
      expect(adr).toContain(tool);
    }
    expect(adr).toContain("`com.myapp.core`");
    expect(adr).not.toMatch(/Ruff|basedpyright|pytest|ESLint|Prettier/);
    expect(adr).toContain("- Lint: 0 violations\n");
    expect(adr).toContain("- Format: 0 unformatted files\n");
    expect(adr).not.toContain(".numenor-baseline/");
  });

  it("names the baseline files in the adoption ADR when violations were recorded", () => {
    const dir = project();
    const runner: ProcessRunner = {
      run(_command, args, cwd) {
        if (args.includes("--version")) {
          return { exitCode: 0, stdout: MVN_VERSION_21, stderr: "" };
        }
        if (args.includes("dependency:tree")) {
          return { exitCode: 0, stdout: CAPTURED.dependencyTree.boot3.stdout, stderr: "" };
        }
        if (args.includes("spotless:apply")) {
          writeFileSync(
            join(cwd, "src/main/java/com/myapp/App.java"),
            "package com.myapp;\n\npublic class App {\n}\n",
          );
          return { exitCode: 0, stdout: "", stderr: "" };
        }
        if (args.includes("test-compile")) {
          return {
            exitCode: 0,
            stdout: `[WARNING] ${join(cwd, "src/main/java/com/myapp/App.java")}:[3,1] [UnusedVariable] unused\n`,
            stderr: "",
          };
        }
        if (args.includes("-Dgroups=numenor-architecture")) return CAPTURED.archunit.pass;
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    };
    const result = main(FLAGS, { version: "0.4.0", cwd: dir, ports: { runner } });
    expect(result.exitCode).toBe(0);

    const adr = read(dir, "docs/adr/0001-adopt-numenor.md");
    expect(adr).toContain("- Lint: 1 violations in `.numenor-baseline/lint.json`\n");
    expect(adr).toContain("- Format: 1 unformatted files in `.numenor-baseline/format.json`\n");
  });
});
