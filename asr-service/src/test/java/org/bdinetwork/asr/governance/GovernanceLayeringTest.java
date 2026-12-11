package org.bdinetwork.asr.governance;

import org.bdinetwork.asr.testsupport.NotCoreTestFixtures;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;

import static com.tngtech.archunit.core.domain.JavaClass.Predicates.resideInAPackage;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;

/// Pins the layering COMP-547 restored: the governance module owns its own exceptions rather than reaching for a JAX-RS
/// type (which would tie a service-layer throw to the HTTP boundary) or the document module's exception package (a legal
/// cross-module seam for other purposes, but not one governance's own failures should borrow).
/// [org.bdinetwork.asr.error.GlobalExceptionMapper] is the one place that translates a governance exception into a
/// status; the status contract itself is pinned by [org.bdinetwork.asr.governance.rest.TermsAndConditionsResourceTest].
@AnalyzeClasses(packages = "org.bdinetwork.asr.governance..", importOptions = { ImportOption.DoNotIncludeTests.class,
        NotCoreTestFixtures.class })
class GovernanceLayeringTest {

    /// Scoped to the whole governance tree (the service and its exceptions package alike), but not `.rest..`: the REST
    /// resource legitimately depends on `jakarta.ws.rs` for its endpoint annotations, which is a different concern from
    /// a service (or an exception it throws) reaching for a JAX-RS type.
    @ArchTest
    static final ArchRule governance_service_must_not_throw_jaxrs_exceptions = noClasses()
            .that().resideInAPackage("org.bdinetwork.asr.governance..")
            .and().resideOutsideOfPackage("org.bdinetwork.asr.governance.rest..")
            .should().dependOnClassesThat(resideInAPackage("jakarta.ws.rs.."))
            .as("The governance service must throw its own domain exceptions"
                    + " (org.bdinetwork.asr.governance.exceptions), never a jakarta.ws.rs.* type, so it stays decoupled"
                    + " from the HTTP boundary");

    @ArchTest
    static final ArchRule governance_must_not_depend_on_document_exceptions = noClasses()
            .should().dependOnClassesThat(resideInAPackage("org.bdinetwork.asr.document.exceptions.."))
            .as("Governance must not throw the document module's exceptions; it owns its own"
                    + " (org.bdinetwork.asr.governance.exceptions) even where the two happen to map to the same status");
}
