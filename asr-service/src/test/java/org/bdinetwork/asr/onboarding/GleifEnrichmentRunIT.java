package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.List;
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
import org.bdinetwork.asr.onboarding.dto.EnrichmentRunResp;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.marketplace.asr.onboarding.gleif.GleifEnabledProfile;
import org.eclipse.microprofile.rest.client.inject.RestClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// End-to-end verification of the GLEIF Review Enrichment Run against the real database, mirroring
/// [KvkEnrichmentRunIT] at the transition seam with the client stubbed offline. `startReview` of a BE request fires the
/// async Review run; a found LEI lands as a derived identifier under `urn:iso6523:0199` with its GLEIF registration
/// status on the Evidence `reason` (a LAPSED LEI stays visible), the `identifier.lei.verified` check leaves
/// NOT_APPLICABLE, and the TDR-CORE-0008 B3 gatekeeper semantics hold: identical re-run = idempotent no-op, a verified
/// conflicting LEI is never overwritten but surfaced as a blocked write. No LEI is a NORMAL outcome: the run report
/// shows nothing-to-run, never a failure.
@QuarkusTest
@TestProfile(GleifEnabledProfile.class)
@Tag("requires-database")
class GleifEnrichmentRunIT {

    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri LEI = new SchemeUri("urn:iso6523:0199");
    private static final String FOUND_LEI = "529900GB7KCA94ACC940";
    private static final String LEGAL_NAME = "Gleif Probe BV";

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
    @RestClient
    StubGleifLeiClient gleif;

    @BeforeEach
    void resetStub() {
        gleif.reset();
    }

    /// The main tracer bullet: start-review of a BE request triggers the async Review GLEIF lookup; the LAPSED LEI
    /// still lands (never filtered), its status is admin-visible on the Evidence reason, and the check flips.
    @Test
    void submit_beRequest_asyncRunLandsLapsedLeiWithVisibleStatus() {
        var kboNumber = uniqueKboNumber();
        gleif.respondWith(kboNumber, FOUND_LEI, "LAPSED", LEGAL_NAME, "BE"); // GLEIF holds the BARE form for this company
        var requestId = seedSubmitted(kboNumber);

        submitAsOwner(requestId);
        fixtures.awaitEnrichmentSettled();
        assertThat(identifierUris(requestId).stream().anyMatch(uri -> uri.scheme().equals(LEI)))
                .as("async Review run derives the LEI").isTrue();

        assertThat(identifierUris(requestId)).contains(new IdentifierUri(LEI, FOUND_LEI));
        assertThat(leiEvidenceReasons(requestId)).anySatisfy(reason -> assertThat(reason).contains("LAPSED"));
        var run = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(run.status()).isEqualTo("SUCCEEDED");
        // GLEIF is now a step of the assembled BE review enricher (ADR-00030); the run outcome is keyed by that
        // enricher's name, not the individual step's.
        assertThat(outcomeOf(run, "CtnBeReviewEnricher").outcome()).isEqualTo("OK");
        // The dotted form missed, the bare form hit: the one logical lookup spent exactly two HTTP calls, and every
        // later read (evaluations, run report) is offline (TDR-CORE-0008 A2).
        assertThat(gleif.invocations()).isEqualTo(2);
    }

    /// B3 idempotency at the seam: the manual "Enrich now" re-run derives the same LEI — a gatekeeper no-op, no
    /// duplicate identifier, no duplicate Evidence.
    @Test
    void enrichManually_afterLeiLanded_idempotentNoDuplicates() {
        var kboNumber = uniqueKboNumber();
        gleif.respondWith(kboNumber, FOUND_LEI, "ISSUED", LEGAL_NAME, "BE");
        var requestId = seedSubmitted(kboNumber);
        submitAsOwner(requestId);
        fixtures.awaitEnrichmentSettled();
        assertThat(identifierUris(requestId).stream().anyMatch(uri -> uri.scheme().equals(LEI)))
                .as("first run lands the LEI").isTrue();
        var evidenceCountAfterFirstRun = leiEvidenceReasons(requestId).size();

        service.enrichManually(requestId);

        assertThat(identifierUris(requestId).stream().filter(uri -> uri.scheme().equals(LEI))).hasSize(1);
        assertThat(leiEvidenceReasons(requestId)).hasSize(evidenceCountAfterFirstRun);
    }

    /// The name guard at the seam: GLEIF's record names another company, so its LEI is not written; the block is
    /// reported for the admin, and the run is not a conflict, so it ends SUCCEEDED.
    @Test
    void submit_leiOfOtherCompany_notWrittenAndReportedWithoutConflict() {
        var kboNumber = uniqueKboNumber();
        gleif.respondWith(kboNumber, FOUND_LEI, "ISSUED", "Other Holding NV", "BE");
        var requestId = seedSubmitted(kboNumber);

        submitAsOwner(requestId);
        fixtures.awaitEnrichmentSettled();
        assertThat(service.latestEnrichmentRun(requestId)
                .filter(run -> run.blockedWrites().stream().anyMatch(write -> write.attemptedValue().equals(FOUND_LEI)))
                .isPresent()).as("async Review run reports the blocked LEI").isTrue();

        assertThat(identifierUris(requestId)).noneMatch(uri -> uri.scheme().equals(LEI));
        var run = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(run.status()).isEqualTo("SUCCEEDED");
        assertThat(run.blockedWrites()).singleElement().satisfies(write -> {
            assertThat(write.reason()).isEqualTo("NAME_MISMATCH");
            assertThat(write.existingValue()).isEqualTo(LEGAL_NAME);
        });
    }

    /// B3 protection at the seam: a VERIFIED intake LEI with a different value is never overwritten — the write is
    /// blocked and surfaced on the run report as a discrepancy for the admin.
    @Test
    void submit_conflictingVerifiedLei_writeBlockedAndReported() {
        var kboNumber = uniqueKboNumber();
        gleif.respondWith(kboNumber, FOUND_LEI, "ISSUED", LEGAL_NAME, "BE");
        var requestId = seedSubmitted(kboNumber);
        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            var verifiedLei = new LegalEntityIdentifier();
            verifiedLei.identifierUri = new IdentifierUri(LEI, "724500XQ0D59JOI0P785");
            verifiedLei.validationStatus = AttributeWithEvidence.Status.Verified;
            request.addIdentifier(verifiedLei);
            identifierRepository.persist(verifiedLei);
            repository.persist(request);
        });

        submitAsOwner(requestId);
        // Submit also runs the Submission-family Enrichment Run synchronously: wait specifically for the
        // async REVIEW-triggered run's record — the one carrying the GLEIF write-block — not merely "a" record, so
        // this never races the submission run's own (unrelated) record.
        fixtures.awaitEnrichmentSettled();
        assertThat(service.latestEnrichmentRun(requestId).map(r -> "REVIEW".equals(r.trigger())).orElse(false))
                .as("async Review run persists its record").isTrue();

        var run = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(run.blockedWrites()).singleElement().satisfies(blocked -> {
            assertThat(blocked.scheme()).isEqualTo("urn:iso6523:0199");
            assertThat(blocked.attemptedValue()).isEqualTo(FOUND_LEI);
            assertThat(blocked.existingValue()).isEqualTo("724500XQ0D59JOI0P785");
        });
        assertThat(identifierUris(requestId)).contains(new IdentifierUri(LEI, "724500XQ0D59JOI0P785"))
                .doesNotContain(new IdentifierUri(LEI, FOUND_LEI));
    }

    /// Most SMEs have no LEI: the run is OK with a recorded nothing-to-run outcome — no failure, no error noise the
    /// admin could mistake for a broken lookup — and `identifier.lei.verified` simply stays NOT_APPLICABLE.
    @Test
    void submit_noLeiFound_runOkWithNothingToRunOutcome() {
        var requestId = seedSubmitted(uniqueKboNumber()); // the stub's default answer is the empty no-LEI page

        submitAsOwner(requestId);
        // The synchronous Submission run persists first; wait for the async Review run that carries the GLEIF outcome.
        fixtures.awaitEnrichmentSettled();
        assertThat(service.latestEnrichmentRun(requestId).map(r -> "REVIEW".equals(r.trigger())).orElse(false))
                .as("async Review run persists its record").isTrue();

        var run = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(run.status()).isEqualTo("SUCCEEDED");
        assertThat(run.failureReason()).isNull();
        assertThat(outcomeOf(run, "CtnBeReviewEnricher").outcome()).isEqualTo("NOTHING_TO_RUN");
        assertThat(identifierUris(requestId)).noneMatch(uri -> uri.scheme().equals(LEI));
    }

    private static EnrichmentRunResp.EnricherOutcomeResp outcomeOf(EnrichmentRunResp run, String enricher) {
        return run.enricherOutcomes().stream().filter(outcome -> outcome.enricher().equals(enricher)).findFirst()
                .orElseThrow(() -> new AssertionError(
                        "No outcome for " + enricher + " on the run report: " + run.enricherOutcomes()));
    }

    private static final AtomicInteger NUMBER_SEQUENCE = new AtomicInteger();

    /// Process-unique bare 10-digit KBO number (leading 0, the pre-2014 form) so seeds never share an open identifier.
    private static String uniqueKboNumber() {
        return String.format("08%08d", NUMBER_SEQUENCE.incrementAndGet());
    }

    private UUID seedSubmitted(String kboNumber) {
        var request = new OnboardingRequest();
        request.legalName = LEGAL_NAME;
        request.applicantName = "Griet Gleif";
        request.applicantEmail = "griet@gleif.example";
        request.applicantUserId = UUID.randomUUID();
        request.intakeCountry = "BE";
        request.submittedAt = Instant.now();

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(KBO, kboNumber);
        identifier.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(identifier);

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

    /// Submits `requestId` as its own owner, where the Review Enrichment Run now dispatches from.
    private void submitAsOwner(UUID requestId) {
        var owner = QuarkusTransaction.requiringNew().call(() -> repository.findById(requestId).applicantUserId);
        transitions.submit(requestId, new Actor(owner));
    }

    private List<IdentifierUri> identifierUris(UUID requestId) {
        return QuarkusTransaction.requiringNew()
                .call(() -> repository.findById(requestId).legalEntityIdentifiersViaJoin().stream()
                        .map(identifier -> identifier.identifierUri).toList());
    }

    /// The `reason` strings of every Automatic Evidence row attached to the request's LEI identifier — where the GLEIF
    /// registration status must be admin-visible.
    private List<String> leiEvidenceReasons(UUID requestId) {
        return QuarkusTransaction.requiringNew()
                .call(() -> repository.findById(requestId).legalEntityIdentifiersViaJoin().stream()
                        .filter(identifier -> identifier.identifierUri.scheme().equals(LEI))
                        .flatMap(identifier -> identifier.getEvidences().stream())
                        .filter(evidence -> evidence.source == Evidence.Source.Automatic)
                        .map(evidence -> evidence.reason == null ? "" : evidence.reason).toList());
    }

}
