package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.dto.EnrichmentRunResp;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// End-to-end verification of the ADR-00030 trigger-family Enrichment Run against the real database, using two
/// sentinel-`QW` family fakes: a [SteadyQwSubmissionEnricher] (submit&rarr;draft) and a
/// [FlakyQwReviewEnricher] (review-start). It pins that (1) review-start resolves **only** the review family; (2) the
/// manual "Enrich now" trigger (COMP-189) runs **both** families and the review family's re-run is an idempotent
/// gatekeeper no-op (TDR-CORE-0008 B3 same-value branch — no duplicate identifier, no duplicate Evidence); and (3) a
/// review-family failure never costs the submission family's already-recorded Evidence, and the admin recovers it via
/// "Enrich now".
@QuarkusTest
@Tag("requires-database")
class MultiEnricherRunIT {

    private static final String PATH = "/v1/onboarding-requests";
    private static final SchemeUri SOURCE_SCHEME = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingEnrichment service;

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Inject
    FlakyQwReviewEnricher flaky;

    @BeforeEach
    void healFlakyEnricher() {
        flaky.failing(false);
    }

    /// Trigger-family routing after COMP-410: submit runs the [SteadyQwSubmissionEnricher] (submission family)
    /// synchronously inside its own transaction, landing the EUID before the caller sees 204, then dispatches the
    /// [FlakyQwReviewEnricher] (review family) asynchronously once that transaction commits — both families hang off the
    /// one act now, which is correct and not a conflict (COMP-410 key fact), unlike the retired admin `startReview`
    /// claim step this test used to isolate against.
    @Test
    void submit_runsSubmissionSynchronouslyThenDispatchesReviewAsync_bothFamiliesLand() {
        var sourceNumber = uniqueNumber();
        var requestId = seedSubmitted(sourceNumber);

        submitAsOwner(requestId);
        assertThat(identifierUris(requestId)).contains(SteadyQwSubmissionEnricher.steadyEuidFor(sourceNumber));

        fixtures.awaitEnrichmentSettled();
        assertThat(service.latestEnrichmentRun(requestId).map(r -> "REVIEW".equals(r.trigger())).orElse(false))
                .as("async Review run persists its record").isTrue();

        var run = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(run.trigger()).isEqualTo("REVIEW");
        assertThat(run.status()).isEqualTo("SUCCEEDED");
        assertThat(outcomeOf(run, "FlakyQwReviewEnricher").outcome()).isEqualTo("OK");

        assertThat(identifierUris(requestId)).contains(FlakyQwReviewEnricher.reviewLeiFor(sourceNumber));
    }

    /// The MANUAL "Enrich now" trigger runs both families; the review family's re-run over an already-landed LEI is an
    /// idempotent gatekeeper no-op (one identifier, one Evidence), and the submission family's EUID lands alongside it.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void enrichNow_runsBothFamilies_reviewRerunIsIdempotent() {
        var sourceNumber = uniqueNumber();
        var requestId = seedSubmitted(sourceNumber);
        var reviewLei = FlakyQwReviewEnricher.reviewLeiFor(sourceNumber);
        var steadyEuid = SteadyQwSubmissionEnricher.steadyEuidFor(sourceNumber);

        submitAsOwner(requestId);
        fixtures.awaitEnrichmentSettled();
        assertThat(service.latestEnrichmentRun(requestId).map(r -> "REVIEW".equals(r.trigger())).orElse(false))
                .as("async Review run persists its record").isTrue();

        given().when().post(PATH + "/" + requestId + "/enrich").then().statusCode(200);

        var recovered = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(recovered.trigger()).isEqualTo("MANUAL");
        assertThat(recovered.status()).isEqualTo("SUCCEEDED");
        assertThat(outcomeOf(recovered, "SteadyQwSubmissionEnricher").outcome()).isEqualTo("OK");
        assertThat(outcomeOf(recovered, "FlakyQwReviewEnricher").outcome()).isEqualTo("OK");

        assertThat(identifierUris(requestId)).contains(steadyEuid, reviewLei);
        assertThat(identifierUris(requestId).stream().filter(reviewLei::equals)).hasSize(1);
        assertThat(automaticEvidenceCount(requestId, reviewLei))
                .as("the review family's re-run writes no duplicate Evidence").isEqualTo(1);
    }

    /// A review-family failure at review-start makes the run FAILED, and the admin's "Enrich now" recovers it: the
    /// healed review LEI now lands and the submission EUID lands beside it — the submission family is never lost to the
    /// review family's earlier failure.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void submit_reviewFamilyThrows_thenEnrichNowRecoversAndSubmissionLands() {
        flaky.failing(true);
        var sourceNumber = uniqueNumber();
        var requestId = seedSubmitted(sourceNumber);

        submitAsOwner(requestId);
        fixtures.awaitEnrichmentSettled();
        assertThat(service.latestEnrichmentRun(requestId).map(r -> "REVIEW".equals(r.trigger())).orElse(false))
                .as("async Review run persists its record").isTrue();

        var failed = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(failed.status()).isEqualTo("FAILED");
        assertThat(outcomeOf(failed, "FlakyQwReviewEnricher").failureReason())
                .contains(FlakyQwReviewEnricher.FAILURE_REASON);

        flaky.failing(false);
        given().when().post(PATH + "/" + requestId + "/enrich").then().statusCode(200);

        var recovered = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(recovered.trigger()).isEqualTo("MANUAL");
        assertThat(recovered.status()).isEqualTo("SUCCEEDED");
        assertThat(identifierUris(requestId)).contains(SteadyQwSubmissionEnricher.steadyEuidFor(sourceNumber),
                FlakyQwReviewEnricher.reviewLeiFor(sourceNumber));
    }

    private static EnrichmentRunResp.EnricherOutcomeResp outcomeOf(EnrichmentRunResp run, String enricher) {
        return run.enricherOutcomes().stream().filter(outcome -> outcome.enricher().equals(enricher)).findFirst()
                .orElseThrow(() -> new AssertionError(
                        "No outcome for " + enricher + " on the run report: " + run.enricherOutcomes()));
    }

    private static final AtomicInteger NUMBER_SEQUENCE = new AtomicInteger();

    /// Process-unique 8-digit source number so seeds (and the identifiers derived from them) never collide
    /// across tests.
    private static String uniqueNumber() {
        return String.format("79%06d", NUMBER_SEQUENCE.incrementAndGet());
    }

    private UUID seedSubmitted(String sourceNumber) {
        var request = new OnboardingRequest();
        request.legalName = "Multi Enricher Probe";
        request.applicantName = "Mira Multi";
        request.applicantEmail = "mira@multi.example";
        request.applicantUserId = UUID.randomUUID();
        request.intakeCountry = SteadyQwSubmissionEnricher.SENTINEL_COUNTRY;
        request.street = "Kade";
        request.houseNumber = "7";
        request.postalCode = "1011AB";
        request.city = "Amsterdam";
        request.submittedAt = Instant.now();

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(SOURCE_SCHEME, sourceNumber);
        identifier.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(identifier);

        // Left InProgress: COMP-410 moved the Review Enrichment Run trigger onto the owner's own submit.
        var signedTerms = new OnboardingDecisionAttribute();
        signedTerms.type = OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED;
        request.addDecisionAttribute(signedTerms);
        request.markCreated();
        request.transitionTo(OnboardingRequest.Status.InProgress);
        QuarkusTransaction.requiringNew().run(() -> {
            request.legalEntityIdentifiersViaJoin().forEach(identifierRepository::persist);
            repository.persist(request);
        });
        return request.id;
    }

    /// Submits `requestId` as its own owner, where the Review Enrichment Run now dispatches from (COMP-410).
    private void submitAsOwner(UUID requestId) {
        var owner = QuarkusTransaction.requiringNew().call(() -> repository.findById(requestId).applicantUserId);
        transitions.submit(requestId, new Actor(owner));
    }

    private List<IdentifierUri> identifierUris(UUID requestId) {
        return QuarkusTransaction.requiringNew()
                .call(() -> repository.findById(requestId).legalEntityIdentifiersViaJoin().stream()
                        .map(identifier -> identifier.identifierUri).toList());
    }

    /// The Automatic Evidence rows attached to the request's `identifierUri` identifier — the duplicate-write probe.
    private long automaticEvidenceCount(UUID requestId, IdentifierUri identifierUri) {
        return QuarkusTransaction.requiringNew()
                .call(() -> repository.findById(requestId).legalEntityIdentifiersViaJoin().stream()
                        .filter(identifier -> identifier.identifierUri.equals(identifierUri))
                        .flatMap(identifier -> identifier.getEvidences().stream())
                        .filter(evidence -> evidence.source == Evidence.Source.Automatic).count());
    }

}
