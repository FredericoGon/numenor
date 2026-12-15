package com.myapp;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.Architectures.layeredArchitecture;
import static com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

@Tag("numenor-architecture")
class NumenorArchitectureTest {

    private static final String BASE = "com.myapp";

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
                .dependOnClassesThat()
                .resideInAnyPackage(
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
}
