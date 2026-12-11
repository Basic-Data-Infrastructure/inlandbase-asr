package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.attribute.internal.persistence.RegisterExtractRepository;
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
import io.quarkus.test.junit.TestProfile;
import nl.ctn.asr.onboarding.ConditionalEnricherGatesOnProfile;

/// End-to-end verification of the Review KVK Enrichment Run (TDR-CORE-0008) against the real database, mirroring
/// [nl.ctn.asr.onboarding.EuidEnrichmentRunIT] at the orchestrator/transition seam. `startReview` of an NL request
/// dispatches the run strictly **after** the transition commits (the async observer reloads the committed row); the
/// effect is observable as persisted RegisterExtract Evidence (no RSIN identifier) + the `register.*` checks flipping
/// PENDING → real outcomes. The counting stub proves the TDR-CORE-0008 one-call invariant — the count stays 1 across
/// getAttributeRequirements()/checklist reads — and the failure path lands a FAILED run record that the manual "Enrich
/// now" trigger recovers from.
@QuarkusTest
@TestProfile(ConditionalEnricherGatesOnProfile.class)
@Tag("requires-database")
class KvkEnrichmentRunIT {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri RSIN = new SchemeUri("urn:bdi:legal-id:rsin");

    /// The seeded mandate's evidence id per request id, the one evidence the enrichment run did not record.
    private final Map<UUID, UUID> mandateEvidenceIds = new ConcurrentHashMap<>();

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingEnrichment service;

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    RegisterExtractRepository registerExtractRepository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    // The stub carries the @RestClient qualifier (it replaces the real client bean), so it must be looked up with it.
    @Inject
    @RestClient
    StubKvkBasisprofielClient kvk;

    @BeforeEach
    void resetStub() {
        kvk.reset();
    }

    /// The main tracer bullet: submit triggers the async Review run after commit (COMP-410 moved this off the retired
    /// admin startReview act); the run lands the register facts and no RSIN, the register checks flip from PENDING, and
    /// the whole effect cost exactly ONE paid call — unchanged by however many evaluations and reads follow
    /// (TDR-CORE-0008 A2).
    @Test
    void submit_nlRequest_asyncRunLandsRegisterFactsAndNoRsinWithExactlyOneCall() {
        var kvkNummer = uniqueNumber();
        var requestId = seedSubmitted(kvkNummer);

        var before = evaluate(requestId);
        submitAsOwner(requestId);
        fixtures.awaitEnrichmentSettled();
        assertThat(service.latestEnrichmentRun(requestId).map(run -> "REVIEW".equals(run.trigger())).orElse(false))
                .as("async Review run persists its record").isTrue();

        var after = evaluate(requestId);
        assertThat(outcomeOf(before, "register.active")).isEqualTo(CheckOutcome.PENDING);
        assertThat(outcomeOf(after, "register.active")).isEqualTo(CheckOutcome.SATISFIED);
        // Intake name "Kvk Probe" vs register "Test BV Donald": a real discrepancy, surfaced FAILED, never blocking.
        assertThat(outcomeOf(after, "register.name-match")).isEqualTo(CheckOutcome.FAILED);
        // The run derives no RSIN identifier from the register profile (TDR-INLANDBASE-0081).
        assertThat(identifierUris(requestId)).contains(new IdentifierUri(KVK, kvkNummer))
                .noneMatch(uri -> uri.scheme().equals(RSIN));
        // The run report is on the read side, SUCCEEDED, trigger REVIEW.
        var run = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(run.status()).isEqualTo("SUCCEEDED");
        assertThat(run.trigger()).isEqualTo("REVIEW");

        // Exactly one RegisterExtract evidence hangs off the KvK identifier, and it stores no RSIN (TDR-INLANDBASE-0081).
        QuarkusTransaction.requiringNew().run(() -> {
            var req = repository.findById(requestId);
            var kvkId = req.legalEntityIdentifiersViaJoin().stream()
                    .filter(id -> id.identifierUri.scheme().equals(KVK)).findFirst().orElseThrow();
            var kvkEvidence = kvkId.getEvidences().stream()
                    .filter(evidence -> !evidence.id.equals(mandateEvidenceIds.get(requestId)))
                    .toList();
            assertThat(kvkEvidence).hasSize(1);
            assertThat(kvkEvidence.getFirst().type).isEqualTo("RegisterExtract");
            assertThat(registerExtractRepository.findByEvidence(kvkEvidence.getFirst())).isPresent()
                    .get().satisfies(extract -> assertThat(extract.rsin).isNull());

            assertThat(kvkId.getAttestations())
                    .filteredOn(a -> !a.evidence.id.equals(mandateEvidenceIds.get(requestId)))
                    .extracting(a -> a.attestationType).containsExactlyInAnyOrder("present", "active");
        });

        // One-call proof: everything after the run — evaluations, checklist reads, run-report reads — is offline.
        evaluate(requestId);
        evaluate(requestId);
        service.latestEnrichmentRun(requestId);
        assertThat(kvk.invocations()).isEqualTo(1);
    }

    /// The Evaluator stays pure (ADR-00026/TDR-CORE-0008 A2): a plain `getAttributeRequirements()` read never spends a
    /// paid call.
    @Test
    void evaluate_isPure_spendsNoPaidCall() {
        var requestId = seedSubmitted(uniqueNumber());

        evaluate(requestId);
        evaluate(requestId);

        assertThat(kvk.invocations()).isZero();
    }

    /// The failure path (TDR-CORE-0008): the forced-error KVK number makes the poll throw; the run lands as a persisted
    /// FAILED record (visible on the admin read side — why register data is absent), and the COMP-189 manual "Enrich
    /// now" trigger re-runs the enricher and succeeds once the register answers.
    @Test
    void submit_kvkPollFails_persistsFailedRunAndManualEnrichRecovers() {
        var requestId = seedSubmitted(StubKvkBasisprofielClient.FORCED_ERROR_KVK);

        submitAsOwner(requestId);
        // Submit also runs the Submission-family Enrichment Run synchronously (COMP-410): wait specifically for the
        // async REVIEW-triggered run, not merely "a" record, so this never races the submission run's own record.
        fixtures.awaitEnrichmentSettled();
        assertThat(service.latestEnrichmentRun(requestId).map(r -> "REVIEW".equals(r.trigger())).orElse(false))
                .as("async Review run persists its record").isTrue();

        var failed = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(failed.status()).isEqualTo("FAILED");
        // The outcome is now per assembled enricher (ADR-00030): the KVK step failure surfaces on the run record.
        assertThat(failed.failureReason()).contains("KVK");

        // Recovery: the register answers now; the admin's manual re-run succeeds and lands the facts.
        kvk.respondWith(StubKvkBasisprofielClient.FORCED_ERROR_KVK,
                StubKvkBasisprofielClient.defaultProfile(StubKvkBasisprofielClient.FORCED_ERROR_KVK));
        var delta = service.enrichManually(requestId);

        assertThat(delta.isEmpty()).isFalse();
        var recovered = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(recovered.status()).isEqualTo("SUCCEEDED");
        assertThat(recovered.trigger()).isEqualTo("MANUAL");
        assertThat(identifierUris(requestId)).noneMatch(uri -> uri.scheme().equals(RSIN));
    }

    /// the request carries an RSIN as an intake value. The run no longer derives one, so there is nothing to conflict
    /// with: no write is blocked and the intake value survives untouched.
    @Test
    void submit_intakeRsin_notTouchedAndNoBlockedWrite() {
        var kvkNummer = uniqueNumber();
        var requestId = seedSubmitted(kvkNummer);
        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            var intakeRsin = new LegalEntityIdentifier();
            intakeRsin.identifierUri = new IdentifierUri(RSIN, "999999999");
            intakeRsin.validationStatus = AttributeWithEvidence.Status.Pending;
            request.addIdentifier(intakeRsin);
            identifierRepository.persist(intakeRsin);
            repository.persist(request);
        });

        submitAsOwner(requestId);
        // Submit also runs the Submission-family Enrichment Run synchronously (COMP-410): wait specifically for the
        // async REVIEW-triggered run's record — the one carrying the write-block — not merely "a" record, so this
        // never races the submission run's own (unrelated) record.
        fixtures.awaitEnrichmentSettled();
        assertThat(service.latestEnrichmentRun(requestId).map(r -> "REVIEW".equals(r.trigger())).orElse(false))
                .as("async Review run persists its record").isTrue();

        var run = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(run.blockedWrites()).isEmpty();
        // The intake value survives untouched, and no derived RSIN joins it.
        assertThat(identifierUris(requestId)).filteredOn(uri -> uri.scheme().equals(RSIN))
                .containsExactly(new IdentifierUri(RSIN, "999999999"));
    }

    private static final AtomicInteger NUMBER_SEQUENCE = new AtomicInteger();

    /// Process-unique 8-digit register number so the partial unique index on open identifiers never collides.
    private static String uniqueNumber() {
        while (true) {
            var candidate = String.format("77%05d", NUMBER_SEQUENCE.incrementAndGet());
            int sum = 0;
            for (int i = 0; i < 7; i++) {
                sum += Character.getNumericValue(candidate.charAt(i)) * (8 - i);
            }
            int d8 = (11 - (sum % 11)) % 11;
            if (d8 <= 9) {
                return candidate + d8;
            }
        }
    }

    private UUID seedSubmitted(String kvkNummer) {
        var request = new OnboardingRequest();
        request.legalName = "Kvk Probe";
        request.applicantName = "Karel Probe";
        request.applicantEmail = "karel@kvk.example";
        request.applicantUserId = UUID.randomUUID();
        request.intakeCountry = "NL";
        request.street = "Kade";
        request.houseNumber = "5";
        request.postalCode = "1011AB";
        request.city = "Amsterdam";
        request.submittedAt = Instant.now();

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(KVK, kvkNummer);
        identifier.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(identifier);

        // Left InProgress, not NeedsReview: COMP-410 moved the Review Enrichment Run trigger from the admin's
        // retired startReview onto the owner's own submit, so every caller here drives the transition through
        // #submitAsOwner instead of seeding straight into the review state.
        OnboardingFixtures.signTerms(request, Evidence.Status.Pending);
        OnboardingFixtures.recordMandate(request);
        request.markCreated();
        request.transitionTo(OnboardingRequest.Status.InProgress);
        QuarkusTransaction.requiringNew().run(() -> {
            request.legalEntityIdentifiersViaJoin().forEach(identifierRepository::persist);
            repository.persist(request);
        });
        mandateEvidenceIds.put(request.id, OnboardingFixtures.mandateOf(request).id);
        return request.id;
    }

    /// Submits `requestId` as its own owner, which is where the Review Enrichment Run now dispatches from (COMP-410):
    /// the seeded fixtures already carry an address and identifier, so the submit gate passes.
    private void submitAsOwner(UUID requestId) {
        var owner = QuarkusTransaction.requiringNew().call(() -> repository.findById(requestId).applicantUserId);
        transitions.submit(requestId, new Actor(owner));
    }

    private Evaluation evaluate(UUID requestId) {
        return QuarkusTransaction.requiringNew().call(() -> service.evaluate(repository.findById(requestId)));
    }

    private List<IdentifierUri> identifierUris(UUID requestId) {
        return QuarkusTransaction.requiringNew()
                .call(() -> repository.findById(requestId).legalEntityIdentifiersViaJoin().stream()
                        .map(identifier -> identifier.identifierUri).toList());
    }

    private static CheckOutcome outcomeOf(Evaluation evaluation, String checkId) {
        return evaluation.checks().stream().filter(check -> check.checkId().equals(checkId)).findFirst()
                .orElseThrow(() -> new AssertionError("No check " + checkId + " in " + evaluation.checks())).outcome();
    }
}
