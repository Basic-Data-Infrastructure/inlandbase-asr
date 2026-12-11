package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.eclipse.microprofile.rest.client.inject.RestClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// A Belgian applicant's own VAT number against the one `BeVatEnricher` derives from a differing KBO number, with both
/// enrichers really running: once `ViesEnricher` has attested the applicant's number `active`, a later run's derivation
/// is blocked and reported, and the applicant's number survives. VIES and the CBE register are answered by
/// [StubViesClient] and [StubCbePublicSearchClient].
@QuarkusTest
@Tag("requires-database")
class BelgianVatOverwriteEnrichmentRunIT {

    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri VAT = new SchemeUri("urn:bdi:legal-id:vat");

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingEnrichment service;

    @Inject
    OnboardingFixtures fixtures;

    // The stub carries the @RestClient qualifier (it replaces the real client bean), so it must be looked up with it.
    @Inject
    @RestClient
    StubViesClient vies;

    @Inject
    StubCbePublicSearchClient cbe;

    @BeforeEach
    void resetStubs() {
        vies.reset();
        cbe.reset();
    }

    @Test
    void enrich_derivedVatDiffersFromValidatedApplicantVat_applicantVatSurvivesAndCollisionIsBlocked() {
        var kboNumber = uniqueEnterpriseNumber("06");
        var applicantVat = "BE" + uniqueEnterpriseNumber("05");
        var derivedVat = "BE" + kboNumber;
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedInProgress(owner, kboNumber, applicantVat);

        // Submit runs the Submission Enrichment Run and dispatches the Review one.
        transitions.submit(requestId, owner);
        fixtures.awaitEnrichmentSettled();
        assertThat(service.latestEnrichmentRun(requestId).map(run -> "REVIEW".equals(run.trigger()))
                .orElse(false)).as("async Review run persists its record").isTrue();
        assertThat(isAttestedActiveByVies(requestId, applicantVat)).isTrue();

        service.enrichManually(requestId);

        var run = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(run.blockedWrites()).singleElement().satisfies(blocked -> {
            assertThat(blocked.scheme()).isEqualTo(VAT.value());
            assertThat(blocked.attemptedValue()).isEqualTo(derivedVat);
            assertThat(blocked.existingValue()).isEqualTo(applicantVat);
        });
        assertThat(vatNumbers(requestId)).containsExactly(applicantVat);
        assertThat(isAttestedActiveByVies(requestId, applicantVat)).isTrue();
    }

    private static final AtomicInteger NUMBER_SEQUENCE = new AtomicInteger();

    /// Returns a process-unique, mod-97-valid Belgian enterprise number starting with `prefix`, so `BeVatEnricher`
    /// derives from it and the partial unique index on open identifiers never collides.
    private static String uniqueEnterpriseNumber(String prefix) {
        var body = prefix + String.format("%06d", NUMBER_SEQUENCE.incrementAndGet());
        return body + String.format("%02d", 97 - Integer.parseInt(body) % 97);
    }

    private UUID seedInProgress(Actor owner, String kboNumber, String applicantVat) {
        return fixtures.aRequest().country("BE").ownedBy(owner.sub())
                .identifier(KBO, kboNumber, AttributeWithEvidence.Status.Pending)
                .identifier(VAT, applicantVat, AttributeWithEvidence.Status.Pending).withoutRegisterExtract()
                .in(OnboardingRequest.Status.InProgress).id;
    }

    private List<String> vatNumbers(UUID requestId) {
        return fixtures.withRequest(requestId, request -> request.legalEntityIdentifiersViaJoin().stream()
                .filter(identifier -> identifier.identifierUri.scheme().equals(VAT))
                .map(identifier -> identifier.identifierUri.value()).toList());
    }

    private boolean isAttestedActiveByVies(UUID requestId, String vatNumber) {
        return fixtures.withRequest(requestId, request -> request.legalEntityIdentifiersViaJoin().stream()
                .filter(identifier -> identifier.identifierUri.equals(new IdentifierUri(VAT, vatNumber)))
                .flatMap(identifier -> identifier.getAttestations().stream())
                .anyMatch(attestation -> attestation.attestationType.equals(AttestationType.ACTIVE)
                        && attestation.evidence.type.equals(EvidenceTypes.VAT_VALIDATION)));
    }

}
