package org.bdinetwork.asr.document;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;

import static com.tngtech.archunit.core.domain.JavaClass.Predicates.resideInAPackage;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;

@AnalyzeClasses(packages = "org.bdinetwork.asr.document..", importOptions = ImportOption.DoNotIncludeTests.class)
class DocumentLayeringTest {

    @ArchTest
    static final ArchRule document_service_must_not_throw_jaxrs_exceptions = noClasses()
            .that().resideInAPackage("org.bdinetwork.asr.document..")
            .and().resideOutsideOfPackage("org.bdinetwork.asr.document.rest..")
            .should().dependOnClassesThat(resideInAPackage("jakarta.ws.rs.."))
            .as("The document service must throw its own domain exceptions"
                    + " (org.bdinetwork.asr.document.exceptions), never a jakarta.ws.rs.* type, so it stays decoupled"
                    + " from the HTTP boundary");
}
