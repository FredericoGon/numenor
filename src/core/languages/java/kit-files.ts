import type { JavaKit } from "./kit.ts";
import { javaPackagePath, type JavaSettings } from "./settings.ts";

function javaReadme(kitVersion: string): string {
  return [
    "# Númenor",
    "",
    `This folder is managed by Númenor ${kitVersion}. Do not edit it: \`numenor check\` fails when it differs`,
    "from what the pinned kit version generates, and `numenor upgrade` rewrites it.",
    "",
    "The kit's Maven profile lives between the `numenor:start` and `numenor:end` markers in `pom.xml`",
    "and is kit-owned too. Put project-specific Maven settings outside that marked region.",
    "",
  ].join("\n");
}

/** Generates `.numenor/arch-test/<base>/NumenorArchitectureTest.java` with ADR 0015's five rules. */
export function generateArchitectureTest(basePackage: string): string {
  return `package ${basePackage};

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.Architectures.layeredArchitecture;
import static com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices;

import com.tngtech.archunit.base.DescribedPredicate;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import java.io.Serializable;
import java.net.URI;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

@Tag("numenor-architecture")
class NumenorArchitectureTest {

    private static final String BASE = "${basePackage}";

    private final JavaClasses classes =
            new ClassFileImporter()
                    .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
                    .importPackages(BASE);

    @Test
    void layersRespectDependencyDirection() {
        layeredArchitecture()
                .consideringOnlyDependenciesInLayers()
                .layer("Core")
                .definedBy(BASE + ".core..")
                .layer("Adapters")
                .definedBy(BASE + ".adapters..")
                .layer("Entrypoints")
                .definedBy(BASE + ".entrypoints..")
                .whereLayer("Entrypoints")
                .mayNotBeAccessedByAnyLayer()
                .whereLayer("Adapters")
                .mayOnlyBeAccessedByLayers("Entrypoints")
                .whereLayer("Core")
                .mayOnlyBeAccessedByLayers("Adapters", "Entrypoints")
                .allowEmptyShould(true)
                .check(classes);
    }

    @Test
    void coreDoesNotDependOnOutsideWorld() {
        noClasses()
                .that()
                .resideInAPackage(BASE + ".core..")
                .should()
                .dependOnClassesThat(
                        JavaClass.Predicates.resideInAnyPackage(
                                        "jakarta.persistence..",
                                        "javax.persistence..",
                                        "java.sql..",
                                        "org.springframework.data..",
                                        "org.springframework.ldap..",
                                        "jakarta.servlet..",
                                        "org.springframework.web..",
                                        "java.net..",
                                        "org.springframework.web.client..",
                                        "feign..",
                                        "org.springframework.cloud.openfeign..",
                                        "java.io..",
                                        "java.nio.file..",
                                        "org.springframework.transaction..",
                                        "org.springframework.security..")
                                .and(
                                        DescribedPredicate.not(
                                                JavaClass.Predicates.equivalentTo(URI.class)))
                                .and(
                                        DescribedPredicate.not(
                                                JavaClass.Predicates.equivalentTo(
                                                        Serializable.class))))
                .allowEmptyShould(true)
                .check(classes);
    }

    @Test
    void adaptersDoNotDependOnEachOther() {
        slices().matching(BASE + ".adapters.(*)..")
                .should()
                .notDependOnEachOther()
                .allowEmptyShould(true)
                .check(classes);
    }

    @Test
    void noClassesDirectlyInAdaptersPackage() {
        noClasses()
                .that()
                .resideInAPackage(BASE + ".adapters")
                .and()
                .haveSimpleNameNotEndingWith("package-info")
                .should()
                .beTopLevelClasses()
                .allowEmptyShould(true)
                .check(classes);
    }

    @Test
    void corePackagesAreFreeOfCycles() {
        slices().matching(BASE + ".core.(*)..")
                .should()
                .beFreeOfCycles()
                .allowEmptyShould(true)
                .check(classes);
    }

    @Test
    void coreDoesNotDependOnLegacyCode() {
        noClasses()
                .that()
                .resideInAPackage(BASE + ".core..")
                .should()
                .dependOnClassesThat(
                        JavaClass.Predicates.resideInAPackage(BASE + "..")
                                .and(
                                        JavaClass.Predicates.resideOutsideOfPackage(
                                                BASE + ".core..")))
                .allowEmptyShould(true)
                .check(classes);
    }
}
`;
}

/** Points the preset's core-only Javadoc rule at the project's core, for either path separator. */
function renderCheckstyle(template: string, basePackage: string): string {
  return template.replaceAll("{{packagePath}}", basePackage.replaceAll(".", "[/\\\\]"));
}

/**
 * The kit-owned `.numenor/` folder of a Java project, as relative path to content. A pure function
 * of the kit version, the kit's presets and the project's settings.
 */
export function generateJavaNumenorDir(
  kitVersion: string,
  kit: JavaKit,
  settings: JavaSettings,
): Readonly<Record<string, string>> {
  const pages = Object.fromEntries(
    Object.entries(kit.pages).map(([page, text]) => [`.numenor/pages/${page}`, text] as const),
  );
  const archPath = `.numenor/arch-test/${javaPackagePath(settings.package)}/NumenorArchitectureTest.java`;
  return {
    ...pages,
    ".numenor/README.md": javaReadme(kitVersion),
    ".numenor/checkstyle.xml": renderCheckstyle(kit.checkstyleXml, settings.package),
    ".numenor/error-prone.args": kit.errorProneArgs,
    ".numenor/versions.json": `${JSON.stringify(kit.versions, null, 2)}\n`,
    [archPath]: generateArchitectureTest(settings.package),
  };
}
