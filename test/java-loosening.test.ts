import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  CHECKSTYLE_REPORT,
  JAVA_FORMAT_BASELINE,
  JAVA_LINT_BASELINE,
} from "../src/core/languages/java/baselines.ts";
import { findJavaSuppressions, javaLoosenings } from "../src/core/languages/java/loosening.ts";
import { NUMENOR_END, NUMENOR_START } from "../src/core/languages/java/pom-text.ts";
import { looseningFingerprint } from "../src/core/loosening.ts";
import type { ProcessRunner, RunResult } from "../src/core/ports.ts";
import { main } from "../src/entrypoints/main.ts";

const repoRoot = new URL("..", import.meta.url).pathname;
const CAPTURED = JSON.parse(
  readFileSync(join(repoRoot, "test/fixtures/java/captured/java-tools.json"), "utf8"),
) as {
  readonly spotless: { readonly pass: RunResult };
  readonly compile: { readonly pass: RunResult };
  readonly checkstyle: { readonly pass: RunResult };
  readonly archunit: { readonly pass: RunResult };
  readonly tests: { readonly pass: RunResult };
  readonly dependencyTree: { readonly boot3: RunResult };
};
const CHECKSTYLE_CLEAN_XML = readFileSync(
  join(repoRoot, "test/fixtures/java/captured/checkstyle-result-clean.xml"),
  "utf8",
);

const MVN_VERSION_21 = [
  "Apache Maven 3.10.0 (c43a36b8d67be7e0805a411bc0898af1a51f5472)",
  "Java version: 21.0.13.0.3, vendor: Arch Linux, runtime: /usr/lib/jvm/java-21-openjdk",
  "",
].join("\n");

const SIMPLE_POM = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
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

const NULL_MARKED_CORE = [
  "@NullMarked",
  "package com.myapp.core;",
  "",
  "import org.jspecify.annotations.NullMarked;",
  "",
].join("\n");

const temps: string[] = [];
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

function fillProject(result: RunResult, cwd: string): RunResult {
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.replaceAll("<project>", cwd),
    stderr: result.stderr.replaceAll("<project>", cwd),
  };
}

const cleanRunner: ProcessRunner = {
  run(_command, args, cwd) {
    if (args.includes("--version")) return { exitCode: 0, stdout: MVN_VERSION_21, stderr: "" };
    if (args.includes("dependency:tree")) return fillProject(CAPTURED.dependencyTree.boot3, cwd);
    if (args.includes("spotless:apply")) return fillProject(CAPTURED.spotless.pass, cwd);
    if (args.includes("test-compile")) return fillProject(CAPTURED.compile.pass, cwd);
    if (args.includes("checkstyle:check")) {
      write(cwd, { [CHECKSTYLE_REPORT]: CHECKSTYLE_CLEAN_XML.replaceAll("<project>", cwd) });
      return fillProject(CAPTURED.checkstyle.pass, cwd);
    }
    if (args.includes("-Dgroups=numenor-architecture")) {
      return fillProject(CAPTURED.archunit.pass, cwd);
    }
    if (args.includes("-DexcludedGroups=numenor-architecture")) {
      return fillProject(CAPTURED.tests.pass, cwd);
    }
    return { exitCode: 0, stdout: "", stderr: "" };
  },
};

function run(dir: string, ...args: string[]) {
  return main(args, { version: "0.4.0", cwd: dir, ports: { runner: cleanRunner } });
}

function adoptedOnBranch(extra: Record<string, string> = {}, subdir?: string): string {
  const repo = mkdtempSync(join(tmpdir(), "numenor-loosen-java-"));
  temps.push(repo);
  sh(repo, "git", "init", "-q", "-b", "main");
  sh(repo, "git", "config", "user.email", "t@example.com");
  sh(repo, "git", "config", "user.name", "t");
  const project = subdir === undefined ? repo : join(repo, subdir);
  write(project, {
    ".gitignore": "target/\nnode_modules/\n",
    "pom.xml": SIMPLE_POM,
    "src/main/java/com/myapp/core/Greeting.java":
      "package com.myapp.core;\n\npublic record Greeting(String text) {}\n",
    ...extra,
  });
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-q", "-m", "start");
  const init = run(project, "init", "--java", "--pattern", "hexagonal", "--package", "com.myapp");
  if (init.exitCode !== 0) throw new Error(`${init.stdout}\n${init.stderr}`);
  sh(repo, "git", "add", "-A");
  sh(repo, "git", "commit", "-q", "-m", "adopt");
  sh(repo, "git", "checkout", "-q", "-b", "feature");
  return project;
}

function expectLooseningAndApprove(dir: string, text: string, wholeCheckPasses = true): void {
  const failed = run(dir, "check");
  expect(failed.exitCode).toBe(1);
  expect(failed.stdout).toContain("loosening guard: FAILED");
  expect(failed.stdout).toContain(text);
  const approved = run(dir, "approve-loosening", "--reason", "needed for legacy interop");
  if (approved.exitCode !== 0) throw new Error(approved.stderr);
  expect(approved.exitCode).toBe(0);
  expect(approved.stdout).toContain("docs/adr/");
  const passed = run(dir, "check");
  expect(readFileSync(join(dir, "node_modules/.cache/numenor/check.log"), "utf8")).toContain(
    "loosening(s) approved in docs/adr/",
  );
  expect(passed.stdout).toContain("passed   loosening guard");
  if (wholeCheckPasses) expect(passed.exitCode).toBe(0);
}

describe("findJavaSuppressions", () => {
  it("finds every Java suppression annotation and comment marker, normalizing whitespace", () => {
    const source = [
      "package com.myapp.core;",
      "",
      '@SuppressWarnings("unchecked")',
      '@SuppressWarnings({\n    "rawtypes",\n    "deprecation"\n})',
      '@java.lang.SuppressWarnings("NullAway")',
      '@SuppressWarnings("a)b")',
      '@SuppressFBWarnings("EI_EXPOSE_REP")',
      "@edu.umd.cs.findbugs.annotations.SuppressFBWarnings",
      "@NullUnmarked",
      "@org.jspecify.annotations.NullUnmarked",
      "class Demo {",
      "    int x = 1; // NOPMD - legacy field",
      "    // CHECKSTYLE:OFF: MagicNumber",
      "    int y = 42;",
      "    // spotless:off",
      "    int   z   =   3;",
      "    // spotless:on",
      "    /* spotless:off */",
      "    /*\n     * CHECKSTYLE:OFF\n     */",
      "}",
    ].join("\n");

    expect(findJavaSuppressions(source)).toEqual([
      '@SuppressWarnings("unchecked")',
      '@SuppressWarnings({"rawtypes","deprecation"})',
      '@java.lang.SuppressWarnings("NullAway")',
      '@SuppressWarnings("a)b")',
      '@SuppressFBWarnings("EI_EXPOSE_REP")',
      "@edu.umd.cs.findbugs.annotations.SuppressFBWarnings",
      "@NullUnmarked",
      "@org.jspecify.annotations.NullUnmarked",
      "// NOPMD - legacy field",
      "// CHECKSTYLE:OFF: MagicNumber",
      "// spotless:off",
      "/* spotless:off */",
      "/* * CHECKSTYLE:OFF */",
    ]);
  });

  it("finds the same suppression before and after Spotless reformats it", () => {
    expect(
      findJavaSuppressions('@SuppressWarnings({"a b","c"})\nclass A {} //NOPMD legacy\n'),
    ).toEqual(
      findJavaSuppressions('@SuppressWarnings({\n    "a b", "c"\n})\nclass A {} // NOPMD legacy\n'),
    );
    expect(findJavaSuppressions('@SuppressWarnings("a b")')).not.toEqual(
      findJavaSuppressions('@SuppressWarnings("ab")'),
    );
  });

  it("finds @Generated, which makes Error Prone skip the class, but not longer names", () => {
    expect(
      findJavaSuppressions(
        '@Generated("x")\n@javax.annotation.processing.Generated("y")\n@GeneratedValue\nclass A {}',
      ),
    ).toEqual(['@Generated("x")', '@javax.annotation.processing.Generated("y")']);
  });

  it("ignores suppression text inside comments, string literals, text blocks and longer names", () => {
    const source = [
      '// Do not use @SuppressWarnings("unchecked") or @NullUnmarked here.',
      "/** Avoid {@code @SuppressFBWarnings} in core. */",
      "class Clean {",
      '    String a = "@SuppressWarnings(\\"all\\") // NOPMD // spotless:off // CHECKSTYLE:OFF";',
      '    String b = """',
      '        @SuppressWarnings("unchecked")',
      "        @NullUnmarked",
      "        // spotless:off",
      '        """;',
      "    // spotless:on",
      '    @SuppressWarningsExtra("ok")',
      "    void run() {}",
      "}",
    ].join("\n");

    expect(findJavaSuppressions(source)).toEqual([]);
  });
});

describe("javaLoosenings with in-memory files", () => {
  const BASE_SETTINGS = JSON.stringify(
    {
      version: 1,
      language: "java",
      pattern: "hexagonal",
      package: "com.myapp",
      buildTool: "maven",
      baseBranch: "main",
      legacyModules: [],
    },
    null,
    2,
  );
  const BASE_POM = `<project>\n  <profiles>\n    ${NUMENOR_START}\n    <profile><id>numenor</id></profile>\n    ${NUMENOR_END}\n  </profiles>\n</project>\n`;

  const read = (files: Record<string, string>) => (path: string) => files[path];

  it("reports grown format, lint and architecture baselines", () => {
    const base = {
      "numenor.json": BASE_SETTINGS,
      "pom.xml": BASE_POM,
      [JAVA_FORMAT_BASELINE]: JSON.stringify({ files: ["src/main/java/com/myapp/A.java"] }),
      [JAVA_LINT_BASELINE]: JSON.stringify({
        files: {
          "src/main/java/com/myapp/A.java": { "checkstyle:MethodLength": 1 },
        },
      }),
    };
    const current = {
      "numenor.json": JSON.stringify({
        ...JSON.parse(BASE_SETTINGS),
        legacyModules: ["src/main/java/com/myapp/Old.java"],
      }),
      "pom.xml": BASE_POM,
      [JAVA_FORMAT_BASELINE]: JSON.stringify({
        files: ["src/main/java/com/myapp/A.java", "src/main/java/com/myapp/B.java"],
      }),
      [JAVA_LINT_BASELINE]: JSON.stringify({
        files: {
          "src/main/java/com/myapp/A.java": {
            "checkstyle:MethodLength": 2,
            "errorprone:ArrayEquals": 1,
          },
        },
      }),
    };
    expect(javaLoosenings(read(base), read(current), [], false)).toEqual({
      status: "found",
      loosenings: [
        "format baseline: added src/main/java/com/myapp/B.java",
        "lint baseline: added src/main/java/com/myapp/A.java checkstyle:MethodLength (#2)",
        "lint baseline: added src/main/java/com/myapp/A.java errorprone:ArrayEquals",
        "architecture baseline: added src/main/java/com/myapp/Old.java",
      ],
    });
  });

  it("does not report shrunk baselines, and exempts kit and baseline growth during upgradeOnly", () => {
    const base = {
      "numenor.json": BASE_SETTINGS,
      "pom.xml": BASE_POM,
      [JAVA_FORMAT_BASELINE]: JSON.stringify({ files: ["src/main/java/com/myapp/A.java"] }),
      [JAVA_LINT_BASELINE]: JSON.stringify({
        files: { "src/main/java/com/myapp/A.java": { "checkstyle:MethodLength": 2 } },
      }),
    };
    const shrunk = {
      "numenor.json": BASE_SETTINGS,
      "pom.xml": BASE_POM,
      [JAVA_LINT_BASELINE]: JSON.stringify({
        files: { "src/main/java/com/myapp/A.java": { "checkstyle:MethodLength": 1 } },
      }),
    };
    expect(javaLoosenings(read(base), read(shrunk), [], false)).toEqual({
      status: "found",
      loosenings: [],
    });

    const upgraded = {
      "numenor.json": BASE_SETTINGS,
      "pom.xml": BASE_POM.replace("<id>numenor</id>", "<id>numenor</id><!-- v2 -->"),
      [JAVA_FORMAT_BASELINE]: JSON.stringify({
        files: ["src/main/java/com/myapp/A.java", "src/main/java/com/myapp/B.java"],
      }),
    };
    expect(
      javaLoosenings(read(base), read(upgraded), [".numenor/checkstyle.xml", "pom.xml"], true),
    ).toEqual({
      status: "found",
      loosenings: [],
    });
  });

  it("catches added -nowarn in <compilerArgument>, <compilerArgs>, and <compilerArguments>, ignoring comments", () => {
    const base = { "numenor.json": BASE_SETTINGS, "pom.xml": BASE_POM };

    const withCompilerArgument = {
      ...base,
      "pom.xml": BASE_POM.replace(
        "<profiles>",
        "<build><plugins><plugin><configuration><compilerArgument>-Xlint:all -nowarn</compilerArgument></configuration></plugin></plugins></build>\n  <profiles>",
      ),
    };
    expect(javaLoosenings(read(base), read(withCompilerArgument), ["pom.xml"], false)).toEqual({
      status: "found",
      loosenings: ["pom.xml: added -nowarn compiler argument"],
    });

    const withCompilerArgs = {
      ...base,
      "pom.xml": BASE_POM.replace(
        "<profiles>",
        '<build><plugins><plugin><configuration><compilerArgs combine.children="append"><arg>-nowarn</arg></compilerArgs></configuration></plugin></plugins></build>\n  <profiles>',
      ),
    };
    expect(javaLoosenings(read(base), read(withCompilerArgs), ["pom.xml"], false)).toEqual({
      status: "found",
      loosenings: ["pom.xml: added -nowarn compiler argument"],
    });

    const withCompilerArguments = {
      ...base,
      "pom.xml": BASE_POM.replace(
        "<profiles>",
        "<build><plugins><plugin><configuration><compilerArguments><nowarn/></compilerArguments></configuration></plugin></plugins></build>\n  <profiles>",
      ),
    };
    expect(javaLoosenings(read(base), read(withCompilerArguments), ["pom.xml"], false)).toEqual({
      status: "found",
      loosenings: ["pom.xml: added -nowarn compiler argument"],
    });

    const commentedOut = {
      ...base,
      "pom.xml": BASE_POM.replace(
        "<profiles>",
        "<!-- <compilerArgument>-nowarn</compilerArgument><compilerArgs><arg>-nowarn</arg></compilerArgs> -->\n  <profiles>",
      ),
    };
    expect(javaLoosenings(read(base), read(commentedOut), ["pom.xml"], false)).toEqual({
      status: "found",
      loosenings: [],
    });

    const nonCompilerArg = {
      ...base,
      "pom.xml": BASE_POM.replace(
        "<profiles>",
        "<build><plugins><plugin><configuration><arguments><arg>-nowarn</arg></arguments></configuration></plugin></plugins></build>\n  <profiles>",
      ),
    };
    expect(javaLoosenings(read(base), read(nonCompilerArg), ["pom.xml"], false)).toEqual({
      status: "found",
      loosenings: [],
    });

    const selfClosingAndCdataTag = {
      ...base,
      "pom.xml": BASE_POM.replace(
        "<profiles>",
        [
          "<description><![CDATA[Never set <compilerArgument>-nowarn</compilerArgument>]]></description>",
          "<build><plugins>",
          "<plugin><configuration><compilerArgs /></configuration></plugin>",
          "<plugin><configuration><arguments><arg>-nowarn</arg></arguments></configuration></plugin>",
          "<plugin><configuration><compilerArgs><arg>-parameters</arg></compilerArgs></configuration></plugin>",
          "</plugins></build>",
          "  <profiles>",
        ].join("\n"),
      ),
    };
    expect(javaLoosenings(read(base), read(selfClosingAndCdataTag), ["pom.xml"], false)).toEqual({
      status: "found",
      loosenings: [],
    });

    const withCdataAndSplitComment = {
      ...base,
      "pom.xml": BASE_POM.replace(
        "<profiles>",
        "<build><plugins><plugin><configuration><compilerArgs><arg><![CDATA[-nowarn]]></arg><arg>-no<!-- split -->warn</arg></compilerArgs></configuration></plugin></plugins></build>\n  <profiles>",
      ),
    };
    expect(javaLoosenings(read(base), read(withCdataAndSplitComment), ["pom.xml"], false)).toEqual({
      status: "found",
      loosenings: [
        "pom.xml: added -nowarn compiler argument",
        "pom.xml: added -nowarn compiler argument (#2)",
      ],
    });

    // Even on an upgrade-only branch, adding -nowarn is caught.
    expect(javaLoosenings(read(base), read(withCompilerArgs), ["pom.xml"], true)).toEqual({
      status: "found",
      loosenings: ["pom.xml: added -nowarn compiler argument"],
    });
  });

  const compilerPlugin = (body: string) =>
    `<build><plugins><plugin><artifactId>maven-compiler-plugin</artifactId>${body}</plugin></plugins></build>`;
  const inExecution = (configuration: string) =>
    compilerPlugin(`<executions><execution>${configuration}</execution></executions>`);
  const pomWith = (xml: string) => BASE_POM.replace("<profiles>", `${xml}<profiles>`);
  const found = (
    base: Record<string, string>,
    current: Record<string, string>,
    upgradeOnly = false,
  ) => {
    const settings = { "numenor.json": BASE_SETTINGS };
    const result = javaLoosenings(
      read({ ...settings, ...base }),
      read({ ...settings, ...current }),
      ["pom.xml"],
      upgradeOnly,
    );
    return result.status === "found" ? result.loosenings : result;
  };

  it.each([
    [
      "<showWarnings>false",
      inExecution("<configuration><showWarnings>false</showWarnings></configuration>"),
      "pom.xml: added <showWarnings> that hides warnings in a compiler execution",
    ],
    [
      "<showWarnings> through a property",
      `<properties><loud>false</loud></properties>${inExecution("<configuration><showWarnings>${loud}</showWarnings></configuration>")}`,
      "pom.xml: added <showWarnings> that hides warnings in a compiler execution",
    ],
    [
      "overridden <compilerArgs>",
      inExecution(
        '<configuration><compilerArgs combine.self="override"><arg>-Xlint</arg></compilerArgs></configuration>',
      ),
      "pom.xml: added combine.self that drops the kit's flags in a compiler execution",
    ],
    [
      "overridden <configuration>",
      inExecution("<configuration combine.self='override'><release>21</release></configuration>"),
      "pom.xml: added combine.self that drops the kit's flags in a compiler execution",
    ],
    [
      "-nowarn through nested properties",
      `<properties><a>\${b}</a><b>-nowarn</b></properties>${compilerPlugin("<configuration><compilerArgs><arg>${a}</arg></compilerArgs></configuration>")}`,
      "pom.xml: added -nowarn compiler argument",
    ],
  ])("catches %s, also on an upgrade-only branch", (_label, xml, expected) => {
    expect(found({ "pom.xml": BASE_POM }, { "pom.xml": pomWith(xml) })).toEqual([expected]);
    expect(found({ "pom.xml": BASE_POM }, { "pom.xml": pomWith(xml) }, true)).toEqual([expected]);
    expect(found({ "pom.xml": pomWith(xml) }, { "pom.xml": pomWith(xml) })).toEqual([]);
  });

  it.each([
    [
      "plugin-level settings, which the kit's profile overrides",
      compilerPlugin(
        '<configuration><showWarnings>false</showWarnings><compilerArgs combine.self="override"><arg>-Xlint</arg></compilerArgs></configuration>',
      ),
    ],
    [
      "execution arguments that keep the kit's flags",
      inExecution(
        "<configuration><showWarnings>true</showWarnings><compilerArgs><arg>-parameters</arg></compilerArgs></configuration>",
      ),
    ],
    [
      "another plugin's execution",
      inExecution('<configuration combine.self="override"/>').replace(
        "maven-compiler-plugin",
        "maven-jar-plugin",
      ),
    ],
    [
      "properties that refer to each other",
      `<properties><a>\${b}</a><b>\${a}</b></properties>${compilerPlugin("<configuration><compilerArgs><arg>${a}</arg></compilerArgs></configuration>")}`,
    ],
  ])("allows %s", (_label, xml) => {
    expect(found({ "pom.xml": BASE_POM }, { "pom.xml": pomWith(xml) })).toEqual([]);
  });

  it("looks in the parent poms, and resolves properties across them", () => {
    const child = (xml = "") =>
      BASE_POM.replace(
        "<profiles>",
        `<parent><artifactId>up</artifactId><relativePath>../up</relativePath></parent>${xml}<profiles>`,
      );
    const nowarn = compilerPlugin(
      "<configuration><compilerArgs><arg>-nowarn</arg></compilerArgs></configuration>",
    );
    const quiet = nowarn.replace("-nowarn", "${quiet}");
    const base = { "pom.xml": child(), "../up/pom.xml": "<project></project>" };
    expect(found(base, { ...base, "../up/pom.xml": `<project>${nowarn}</project>` })).toEqual([
      "../up/pom.xml: added -nowarn compiler argument",
    ]);
    expect(
      found(base, {
        "pom.xml": child("<properties><quiet>-nowarn</quiet></properties>"),
        "../up/pom.xml": `<project>${quiet}</project>`,
      }),
    ).toEqual(["../up/pom.xml: added -nowarn compiler argument"]);
    // A parent that names itself ends the walk.
    const loop = "<project><parent><relativePath>pom.xml</relativePath></parent></project>";
    expect(found({ "pom.xml": loop }, { "pom.xml": loop })).toEqual([]);
  });

  it("reports a changed pattern or base package in numenor.json even during upgradeOnly", () => {
    const base = { "numenor.json": BASE_SETTINGS, "pom.xml": BASE_POM };
    const changed = {
      ...base,
      "numenor.json": JSON.stringify({
        ...JSON.parse(BASE_SETTINGS),
        pattern: "other",
        package: "com.other",
      }),
    };
    expect(javaLoosenings(read(base), read(changed), ["numenor.json"], true)).toEqual({
      status: "found",
      loosenings: [
        'numenor.json: changed pattern from "hexagonal" to "other"',
        'numenor.json: changed package from "com.myapp" to "com.other"',
      ],
    });
  });

  it("distinguishes removing @NullMarked from deleting an entire empty subpackage", () => {
    const subPkgInfo = "src/main/java/com/myapp/core/orders/package-info.java";
    const subMarked = [
      "@NullMarked",
      "package com.myapp.core.orders;",
      "import org.jspecify.annotations.NullMarked;",
    ].join("\n");
    const base = {
      "numenor.json": BASE_SETTINGS,
      "pom.xml": BASE_POM,
      "src/main/java/com/myapp/core/package-info.java": NULL_MARKED_CORE,
      [subPkgInfo]: subMarked,
    };

    // Deleting a subpackage's package-info.java while Java files remain in that subpackage fails.
    expect(
      javaLoosenings(
        read(base),
        read({ "numenor.json": BASE_SETTINGS, "pom.xml": BASE_POM }),
        [subPkgInfo],
        false,
        (dir) => dir === "src/main/java/com/myapp/core/orders",
      ),
    ).toEqual({
      status: "found",
      loosenings: [`nullness: removed @NullMarked in ${subPkgInfo}`],
    });

    // Deleting the entire subpackage (no Java files remain) is not a loosening.
    expect(
      javaLoosenings(
        read(base),
        read({ "numenor.json": BASE_SETTINGS, "pom.xml": BASE_POM }),
        [subPkgInfo],
        false,
        () => false,
      ),
    ).toEqual({
      status: "found",
      loosenings: [],
    });

    // Deleting a top-level layer's package-info.java always fails.
    expect(
      javaLoosenings(
        read(base),
        read({ "numenor.json": BASE_SETTINGS, "pom.xml": BASE_POM }),
        ["src/main/java/com/myapp/core/package-info.java"],
        false,
        () => false,
      ),
    ).toEqual({
      status: "found",
      loosenings: [
        "nullness: removed @NullMarked in src/main/java/com/myapp/core/package-info.java",
      ],
    });
  });
});

describe(
  "the loosening guard on a Java project (real git + replayed tool output)",
  { timeout: 30_000 },
  () => {
    it("passes on an unrelated change in a layer or outside the marked pom region", () => {
      const dir = adoptedOnBranch();
      write(dir, {
        "src/main/java/com/myapp/core/Answer.java":
          "package com.myapp.core;\n\npublic record Answer(int value) {}\n",
        "pom.xml": readFileSync(join(dir, "pom.xml"), "utf8").replace(
          "<version>0.1.0-SNAPSHOT</version>",
          "<version>0.2.0-SNAPSHOT</version>",
        ),
      });
      const result = run(dir, "check");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("passed   loosening guard");
    });

    it("catches a changed .numenor/ file and a changed or removed marked pom region", () => {
      const dir = adoptedOnBranch();
      const csPath = join(dir, ".numenor/checkstyle.xml");
      writeFileSync(csPath, `${readFileSync(csPath, "utf8")}\n<!-- edited -->\n`);
      const csFail = run(dir, "check");
      expect(csFail.exitCode).toBe(1);
      expect(csFail.stdout).toContain(
        'loosening guard: FAILED. Standards were loosened compared with base branch "main":',
      );
      expect(csFail.stdout).toContain("  kit file: changed .numenor/checkstyle.xml");
      expect(csFail.stdout).toContain("Undo the loosening");

      const dirPom = adoptedOnBranch();
      const pomPath = join(dirPom, "pom.xml");
      const originalPom = readFileSync(pomPath, "utf8");
      writeFileSync(
        pomPath,
        originalPom.replace(
          "<failsOnError>true</failsOnError>",
          "<failsOnError>false</failsOnError>",
        ),
      );
      const pomEdit = run(dirPom, "check");
      expect(pomEdit.exitCode).toBe(1);
      expect(pomEdit.stdout).toContain("loosening guard: FAILED");
      expect(pomEdit.stdout).toContain("pom.xml: changed marked numenor profile");

      const start = originalPom.indexOf(NUMENOR_START);
      const end = originalPom.indexOf(NUMENOR_END) + NUMENOR_END.length;
      writeFileSync(pomPath, `${originalPom.slice(0, start)}${originalPom.slice(end)}`);
      const pomRemoved = run(dirPom, "check");
      expect(pomRemoved.exitCode).toBe(1);
      expect(pomRemoved.stdout).toContain("pom.xml: removed marked numenor profile");
    });

    it("catches grown format, lint and architecture baselines", () => {
      const dir = adoptedOnBranch();
      write(dir, {
        "src/main/java/com/myapp/Old.java": "package com.myapp;\npublic class Old {}\n",
        [JAVA_FORMAT_BASELINE]: `${JSON.stringify({ files: ["src/main/java/com/myapp/core/Greeting.java"] }, null, 2)}\n`,
        [JAVA_LINT_BASELINE]: `${JSON.stringify({ files: { "src/main/java/com/myapp/core/Greeting.java": { "errorprone:ArrayEquals": 1 } } }, null, 2)}\n`,
      });
      const settingsPath = join(dir, "numenor.json");
      const settings = JSON.parse(readFileSync(settingsPath, "utf8")) as {
        legacyModules: string[];
      };
      settings.legacyModules.push("src/main/java/com/myapp/Old.java");
      writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);

      const failed = run(dir, "check");
      expect(failed.exitCode).toBe(1);
      expect(failed.stdout).toContain("loosening guard: FAILED");
      expect(failed.stdout).toContain(
        "format baseline: added src/main/java/com/myapp/core/Greeting.java",
      );
      expect(failed.stdout).toContain(
        "lint baseline: added src/main/java/com/myapp/core/Greeting.java errorprone:ArrayEquals",
      );
      expect(failed.stdout).toContain(
        "architecture baseline: added src/main/java/com/myapp/Old.java",
      );
    });

    it("catches a removed @NullMarked in a layer's package-info.java", () => {
      const dir = adoptedOnBranch();
      const pkgInfo = "src/main/java/com/myapp/core/package-info.java";
      write(dir, { [pkgInfo]: "package com.myapp.core;\n" });
      const failed = run(dir, "check");
      expect(failed.exitCode).toBe(1);
      expect(failed.stdout).toContain("loosening guard: FAILED");
      expect(failed.stdout).toContain(`nullness: removed @NullMarked in ${pkgInfo}`);
    });

    it.each([
      [
        "<compilerArgument>",
        "<build><plugins><plugin><groupId>org.apache.maven.plugins</groupId><artifactId>maven-compiler-plugin</artifactId><configuration><compilerArgument>-nowarn</compilerArgument></configuration></plugin></plugins></build>",
      ],
      [
        "<compilerArgs><arg>",
        "<build><plugins><plugin><groupId>org.apache.maven.plugins</groupId><artifactId>maven-compiler-plugin</artifactId><configuration><compilerArgs><arg>-nowarn</arg></compilerArgs></configuration></plugin></plugins></build>",
      ],
    ])("catches an added -nowarn in pom.xml via %s and approves it", (_label, snippet) => {
      const dir = adoptedOnBranch();
      const pomPath = join(dir, "pom.xml");
      writeFileSync(
        pomPath,
        readFileSync(pomPath, "utf8").replace("<dependencies>", `${snippet}\n    <dependencies>`),
      );
      expectLooseningAndApprove(dir, "pom.xml: added -nowarn compiler argument");
    });

    it.each([
      ['@SuppressWarnings("unchecked")', '@SuppressWarnings("unchecked")'],
      ['@SuppressWarnings("rawtypes")', '@SuppressWarnings("rawtypes")'],
      ['@SuppressWarnings("deprecation")', '@SuppressWarnings("deprecation")'],
      ['@SuppressWarnings("NullAway")', '@SuppressWarnings("NullAway")'],
      ['@SuppressFBWarnings("EI_EXPOSE_REP")', '@SuppressFBWarnings("EI_EXPOSE_REP")'],
      ["@NullUnmarked", "@NullUnmarked"],
      ['@Generated("x")', '@Generated("x")'],
      ["// NOPMD", "// NOPMD"],
      ["// CHECKSTYLE:OFF", "// CHECKSTYLE:OFF"],
      ["// spotless:off", "// spotless:off"],
    ])("catches an added suppression (%s) and approves it", (marker, expected) => {
      const dir = adoptedOnBranch();
      const file = "src/main/java/com/myapp/core/Suppressed.java";
      write(dir, {
        [file]: `package com.myapp.core;\n\n${marker}\npublic class Suppressed {}\n`,
      });
      expectLooseningAndApprove(dir, `suppression: added ${file} ${JSON.stringify(expected)}`);
    });

    it("allows moving or removing an existing suppression, and flags adding a second copy", () => {
      const file = "src/main/java/com/myapp/core/Existing.java";
      const dir = adoptedOnBranch({
        [file]: [
          "package com.myapp.core;",
          "",
          "public class Existing {",
          '    @SuppressWarnings("unchecked")',
          "    void first() {}",
          "",
          "    void second() {}",
          "}",
          "",
        ].join("\n"),
      });

      // Move the suppression to another line in the same file -> passes!
      write(dir, {
        [file]: [
          "package com.myapp.core;",
          "",
          "public class Existing {",
          "    void first() {}",
          "",
          "    // moved down",
          '    @SuppressWarnings("unchecked")',
          "    void second() {}",
          "}",
          "",
        ].join("\n"),
      });
      const moved = run(dir, "check");
      expect(moved.exitCode).toBe(0);
      expect(moved.stdout).toContain("passed   loosening guard");

      // Remove the suppression -> passes!
      write(dir, {
        [file]: "package com.myapp.core;\n\npublic class Existing {\n    void first() {}\n}\n",
      });
      expect(run(dir, "check").exitCode).toBe(0);

      // Add a second identical suppression -> fails with (#2)!
      write(dir, {
        [file]: [
          "package com.myapp.core;",
          "",
          "public class Existing {",
          '    @SuppressWarnings("unchecked")',
          "    void first() {}",
          '    @SuppressWarnings("unchecked")',
          "    void second() {}",
          "}",
          "",
        ].join("\n"),
      });
      const duplicate = run(dir, "check");
      expect(duplicate.exitCode).toBe(1);
      expect(duplicate.stdout).toContain(
        `suppression: added ${file} ${JSON.stringify('@SuppressWarnings("unchecked")')} (#2)`,
      );
    });

    it("fails again if another loosening is added after approve-loosening", () => {
      const dir = adoptedOnBranch();
      const file = "src/main/java/com/myapp/core/One.java";
      write(dir, {
        [file]: 'package com.myapp.core;\n\n@SuppressWarnings("unchecked")\npublic class One {}\n',
      });
      expectLooseningAndApprove(dir, `suppression: added ${file}`);

      write(dir, {
        "src/main/java/com/myapp/core/Two.java":
          "package com.myapp.core;\n\n// spotless:off\npublic class Two {}\n",
      });
      const secondFail = run(dir, "check");
      expect(secondFail.exitCode).toBe(1);
      expect(secondFail.stdout).toContain("loosening guard: FAILED");
      expect(secondFail.stdout).toContain("spotless:off");
    });

    it("exempts an upgrade-only branch, but not when paired with a source change", () => {
      const dir = adoptedOnBranch();
      const readmePath = join(dir, ".numenor/README.md");
      writeFileSync(
        readmePath,
        readFileSync(readmePath, "utf8").replace("Númenor 0.4.0", "Númenor 0.5.0"),
      );
      const pomPath = join(dir, "pom.xml");
      writeFileSync(
        pomPath,
        readFileSync(pomPath, "utf8").replace(
          "<failsOnError>true</failsOnError>",
          "<failsOnError>false</failsOnError>",
        ),
      );
      write(dir, {
        [JAVA_FORMAT_BASELINE]: `${JSON.stringify({ files: ["src/main/java/com/myapp/core/Greeting.java"] }, null, 2)}\n`,
        "package.json": `${JSON.stringify({ name: "myapp", private: true, scripts: { check: "numenor check" }, devDependencies: { "@fredericogon/numenor": "0.5.0" } }, null, 2)}\n`,
      });

      const upgradeCheck = run(dir, "check");
      expect(upgradeCheck.stdout).toContain("passed   loosening guard");

      // Touching a Java source file makes the branch no longer upgrade-only.
      write(dir, {
        "src/main/java/com/myapp/core/Greeting.java":
          "package com.myapp.core;\n\npublic record Greeting(String text) { /* touched */ }\n",
      });
      const mixedCheck = run(dir, "check");
      expect(mixedCheck.stdout).toContain("FAILED   loosening guard");
      expect(mixedCheck.stdout).toContain(
        'loosening guard: FAILED. This branch upgrades Númenor from 0.4.0 to 0.5.0 compared with base branch "main" and also changes another file: src/main/java/com/myapp/core/Greeting.java.',
      );
      expect(mixedCheck.stdout).toContain(
        "Put the upgrade on a branch of its own, merge it first, then bring this branch up to date.",
      );
      expect(mixedCheck.stdout).toContain("  .numenor/: 1 file changed");
      expect(mixedCheck.stdout).not.toContain("kit file: changed .numenor/README.md");
      expect(mixedCheck.stdout).toContain("  pom.xml: changed marked numenor profile");
      expect(mixedCheck.stdout).toContain("Undo the other loosenings");
    });

    it("omits undo advice on a Java mixed upgrade with only .numenor/ edits, lists suppressions, and accepts pre-existing approvals", () => {
      const dir = adoptedOnBranch();
      const readmePath = join(dir, ".numenor/README.md");
      writeFileSync(
        readmePath,
        readFileSync(readmePath, "utf8").replace("Númenor 0.4.0", "Númenor 0.5.0"),
      );
      const csPath = join(dir, ".numenor/checkstyle.xml");
      writeFileSync(csPath, `${readFileSync(csPath, "utf8")}\n<!-- upgraded -->\n`);
      const sourceFile = "src/main/java/com/myapp/core/Greeting.java";
      write(dir, {
        [sourceFile]:
          "package com.myapp.core;\n\npublic record Greeting(String text) { /* x */ }\n",
      });

      const mixed = run(dir, "check");
      expect(mixed.exitCode).toBe(1);
      expect(mixed.stdout).toContain(
        [
          `loosening guard: FAILED. This branch upgrades Númenor from 0.4.0 to 0.5.0 compared with base branch "main" and also changes another file: ${sourceFile}.`,
          "Put the upgrade on a branch of its own, merge it first, then bring this branch up to date.",
          "  .numenor/: 2 files changed",
        ].join("\n"),
      );
      expect(mixed.stdout).not.toContain("kit file: changed .numenor/");
      expect(mixed.stdout).not.toContain("Undo ");

      // A pre-existing approval computed over the individual kit-file loosenings is still accepted.
      const fp = looseningFingerprint([
        "kit file: changed .numenor/README.md",
        "kit file: changed .numenor/checkstyle.xml",
      ]);
      write(dir, { "docs/adr/0002-loosen-mixed.md": `# Loosen\n\nNúmenor-loosening: ${fp}\n` });
      expect(run(dir, "check").stdout).toContain("passed   loosening guard");
      rmSync(join(dir, "docs/adr/0002-loosen-mixed.md"));

      // Adding a suppression lists it on its own line with undo advice.
      write(dir, {
        [sourceFile]:
          'package com.myapp.core;\n\n@SuppressWarnings("unchecked")\npublic record Greeting(String text) {}\n',
      });
      const withSuppression = run(dir, "check");
      expect(withSuppression.exitCode).toBe(1);
      expect(withSuppression.stdout).toContain("  .numenor/: 2 files changed");
      expect(withSuppression.stdout).toContain(
        `  suppression: added ${sourceFile} ${JSON.stringify('@SuppressWarnings("unchecked")')}`,
      );
      expect(withSuppression.stdout).toContain("Undo the other loosening");
    });

    it("catches -nowarn in a parent pom of the repository, and ignores one outside it", () => {
      const pom = SIMPLE_POM.replace(
        "<groupId>com.myapp</groupId>",
        "<parent><groupId>com.myapp</groupId><artifactId>up</artifactId><version>1</version></parent>",
      );
      const quietParent =
        "<project><build><plugins><plugin><configuration><compilerArgs><arg>-nowarn</arg></compilerArgs></configuration></plugin></plugins></build></project>\n";
      const project = adoptedOnBranch({ "pom.xml": pom, "../pom.xml": "<project/>\n" }, "service");
      write(project, { "../pom.xml": quietParent });
      expectLooseningAndApprove(project, "../pom.xml: added -nowarn compiler argument");

      const outside = mkdtempSync(join(tmpdir(), "numenor-loosen-outside-"));
      temps.push(outside);
      write(outside, { "pom.xml": quietParent });
      const inside = adoptedOnBranch({ "pom.xml": pom });
      const moved = join(outside, "service");
      renameSync(inside, moved);
      expect(run(moved, "check").stdout).toContain("passed   loosening guard");
    });

    it("works when the Java project lives in a repository subfolder", () => {
      const project = adoptedOnBranch({}, "service");
      const file = "src/main/java/com/myapp/core/Sub.java";
      write(project, {
        [file]: "package com.myapp.core;\n\n@NullUnmarked\npublic class Sub {}\n",
      });
      expectLooseningAndApprove(project, `suppression: added ${file} "@NullUnmarked"`);
    });
  },
);
