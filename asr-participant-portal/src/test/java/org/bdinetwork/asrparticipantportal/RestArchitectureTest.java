package org.bdinetwork.asrparticipantportal;

import jakarta.annotation.security.PermitAll;

import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;

import static org.bdinetwork.asrparticipantportal.RestArchRules.restEndpoints;

import io.quarkus.security.Authenticated;

/// ArchUnit rules that pin the REST-boundary conventions for asr-participant-portal BFF.
@AnalyzeClasses(packages = { "org.bdinetwork.asrparticipantportal", "org.bdinetwork.portal" })
public class RestArchitectureTest {

    @ArchTest
    static final ArchRule every_rest_endpoint_must_have_explicit_security_annotation = restEndpoints().should()
            .beAnnotatedWith(Authenticated.class).orShould().beAnnotatedWith(PermitAll.class).because(
                    "every BFF endpoint must explicitly declare its security posture to avoid accidental exposure (TDR-CORE-0031).");
}
