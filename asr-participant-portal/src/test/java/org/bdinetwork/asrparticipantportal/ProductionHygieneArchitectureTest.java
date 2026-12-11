package org.bdinetwork.asrparticipantportal;

import jakarta.ws.rs.container.ContainerResponseFilter;

import org.bdinetwork.archunit.SecurityHygieneRules;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.junit.ArchTests;
import com.tngtech.archunit.lang.ArchRule;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;

/// ArchUnit rules for production hygiene in asr-participant-portal and OWASP ASVS 5.0 compliance.
@AnalyzeClasses(packages = { "org.bdinetwork.asrparticipantportal", "org.bdinetwork.portal" }, importOptions = {
        ImportOption.DoNotIncludeTests.class })
public class ProductionHygieneArchitectureTest {

    @ArchTest
    static final ArchRule security_headers_should_be_configured_globally_not_via_filters = noClasses().should()
            .implement(ContainerResponseFilter.class).because(
                    "security response headers are configured globally via quarkus.http.header.* in application.properties (TDR-CORE-0044).");

    @ArchTest
    static final ArchTests security_hygiene = ArchTests.in(SecurityHygieneRules.class);
}
