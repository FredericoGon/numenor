package com.myapp;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;

import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;

@AnalyzeClasses(packages = "com.myapp")
class ProjectArchTest {

    @ArchTest
    static final ArchRule useCasesArePublic =
            classes().that().haveSimpleNameEndingWith("UseCase").should().bePublic();
}
