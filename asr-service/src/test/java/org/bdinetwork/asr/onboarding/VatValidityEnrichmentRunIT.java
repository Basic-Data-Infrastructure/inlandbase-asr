package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.eclipse.microprofile.rest.client.inject.RestClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;

/// End-to-end verification of the Review VIES VAT-validity Enrichment Run (COMP-195) against the real database,
/// mirroring [KvkEnrichmentRunIT] at the orchestrator/transition seam. `startReview` of a BE request carrying a VAT
/// number dispatches the run after the transition commits; the effect is a persisted VatValidation Evidence verdict and
/// the pure `register.vat-valid` check flipping PENDING → SATISFIED/FAILED. VIES is keyless, so the enricher is always
/// registered (no `@TestProfile` needed); the counting [StubViesClient] proves the one-call invariant and lets a test
/// force an invalid verdict or a `MS_UNAVAILABLE` fault. An invalid VAT never auto-rejects, and a fault lands an
/// isolated FAILED run the COMP-189 manual "Enrich now" trigger recovers.
@QuarkusTest
@Tag("requires-database")
class VatValidityEnrichmentRunIT {

    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri VAT = new SchemeUri("urn:bdi:legal-id:vat");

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

    // The stub carries the @RestClient qualifier (it replaces the real client bean), so it must be looked up with it.
    @Inject
    @RestClient
    StubViesClient vies;

    @BeforeEach
    void resetStub() {
        vies.reset();
    }

    /// The main tracer bullet: start-review triggers the async Review run after commit; the VIES verdict lands as
    /// Automatic VatValidation Evidence on the VAT identifier, `identifier.vat-valid` flips PENDING → SATISFIED, and the
    /// whole effect cost exactly ONE VIES call — unchanged by however many evaluations follow.
    @Test
    void submit_validVat_persistsVerdictAndSatisfiesCheckWithOneCall() {
        var requestId = seedSubmitted("BE0439291125");

        assertThat(outcomeOf(evaluate(requestId), "identifier.vat-valid")).isEqualTo(CheckOutcome.PENDING);
        submitAsOwner(requestId);
        fixtures.awaitEnrichmentSettled();
        assertThat(outcomeOf(evaluate(requestId), "identifier.vat-valid") != CheckOutcome.PENDING)
                .as("async Review run records the VIES verdict").isTrue();

        assertThat(outcomeOf(evaluate(requestId), "identifier.vat-valid")).isEqualTo(CheckOutcome.SATISFIED);
        var run = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(run.status()).isEqualTo("SUCCEEDED");
        assertThat(run.trigger()).isEqualTo("REVIEW");

        // One-call proof: everything after the run — evaluations, checklist reads — is offline.
        evaluate(requestId);
        evaluate(requestId);
        assertThat(vies.invocations()).isEqualTo(1);
    }

    /// An invalid VIES verdict surfaces as a FAILED checklist item — a discrepancy for the admin — and never
    /// auto-rejects the request (the run itself still SUCCEEDS: an invalid VAT is a fact, not a service error).
    @Test
    void submit_invalidVat_checkFailedButRequestNotAutoRejected() {
        var requestId = seedSubmitted("BE" + StubViesClient.INVALID_NUMBER);

        submitAsOwner(requestId);
        fixtures.awaitEnrichmentSettled();
        assertThat(outcomeOf(evaluate(requestId), "identifier.vat-valid") != CheckOutcome.PENDING)
                .as("async Review run records the invalid VIES verdict").isTrue();

        assertThat(outcomeOf(evaluate(requestId), "identifier.vat-valid")).isEqualTo(CheckOutcome.FAILED);
        var run = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(run.status()).isEqualTo("SUCCEEDED");
        // The request is untouched — still under review, never auto-rejected by a failed check.
        assertThat(status(requestId)).isEqualTo(OnboardingRequest.Status.NeedsReview);
    }

    /// A documented VIES fault (`MS_UNAVAILABLE`, carried in the HTTP-200 body) makes ONLY the VIES enricher's outcome
    /// FAILED (COMP-192 isolation); the failed run is persisted (visible to the admin) and the COMP-189 manual "Enrich
    /// now" trigger re-runs and recovers once the member-state service answers.
    @Test
    void submit_viesFault_persistsFailedRunAndManualEnrichRecovers() {
        var requestId = seedSubmitted("BE" + StubViesClient.MS_UNAVAILABLE_NUMBER);

        submitAsOwner(requestId);
        // Submit also runs the Submission-family Enrichment Run synchronously (COMP-410): wait specifically for the
        // async REVIEW-triggered run, not merely "a" record, so this never races the submission run's own record.
        fixtures.awaitEnrichmentSettled();
        assertThat(service.latestEnrichmentRun(requestId).map(r -> "REVIEW".equals(r.trigger())).orElse(false))
                .as("async Review run persists its record").isTrue();

        var failed = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(failed.status()).isEqualTo("FAILED");
        // The outcome is now per assembled enricher (ADR-00030): the VIES step failure surfaces on the run record.
        assertThat(failed.failureReason()).contains("vies-ms-unavailable");
        assertThat(outcomeOf(evaluate(requestId), "identifier.vat-valid")).isEqualTo(CheckOutcome.PENDING);

        // Recovery: the member-state service answers now; the admin's manual re-run succeeds and lands the verdict.
        vies.respondWith(StubViesClient.MS_UNAVAILABLE_NUMBER, StubViesClient.valid(null));
        var delta = service.enrichManually(requestId);

        assertThat(delta.isEmpty()).isFalse();
        var recovered = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(recovered.status()).isEqualTo("SUCCEEDED");
        assertThat(recovered.trigger()).isEqualTo("MANUAL");
        assertThat(outcomeOf(evaluate(requestId), "identifier.vat-valid")).isEqualTo(CheckOutcome.SATISFIED);
    }

    /// The Evaluator stays pure (ADR-00026): a plain `getAttributeRequirements()` read never spends a VIES call.
    @Test
    void evaluate_isPure_spendsNoViesCall() {
        var requestId = seedSubmitted("BE0439291125");

        evaluate(requestId);
        evaluate(requestId);

        assertThat(vies.invocations()).isZero();
    }

    private static final AtomicInteger NUMBER_SEQUENCE = new AtomicInteger();

    /// Process-unique 10-digit KBO number so the partial unique index on open identifiers never collides.
    private static String uniqueKbo() {
        return String.format("08%08d", NUMBER_SEQUENCE.incrementAndGet());
    }

    private UUID seedSubmitted(String vatValue) {
        var request = new OnboardingRequest();
        request.legalName = "Vies Probe BVBA";
        request.applicantName = "Bart Probe";
        request.applicantEmail = "bart@vies.example";
        request.applicantUserId = UUID.randomUUID();
        request.intakeCountry = "BE";
        request.street = "Grote Markt";
        request.houseNumber = "1";
        request.postalCode = "1011AB";
        request.city = "Amsterdam";
        request.submittedAt = Instant.now();

        var kbo = new LegalEntityIdentifier();
        kbo.identifierUri = new IdentifierUri(KBO, uniqueKbo());
        kbo.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(kbo);

        var vat = new LegalEntityIdentifier();
        vat.identifierUri = new IdentifierUri(VAT, vatValue);
        vat.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(vat);

        // Left InProgress: COMP-410 moved the Review Enrichment Run trigger onto the owner's own submit.
        OnboardingFixtures.signTerms(request, Evidence.Status.Pending);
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

    private Evaluation evaluate(UUID requestId) {
        return QuarkusTransaction.requiringNew().call(() -> service.evaluate(repository.findById(requestId)));
    }

    private OnboardingRequest.Status status(UUID requestId) {
        return QuarkusTransaction.requiringNew().call(() -> repository.findById(requestId).status());
    }

    private static CheckOutcome outcomeOf(Evaluation evaluation, String checkId) {
        return evaluation.checks().stream().filter(check -> check.checkId().equals(checkId)).findFirst()
                .orElseThrow(() -> new AssertionError("No check " + checkId + " in " + evaluation.checks())).outcome();
    }

}
