package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.time.LocalDate;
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
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.marketplace.asr.onboarding.kbo.EnterpriseSnapshot;
import org.bdinetwork.marketplace.asr.onboarding.kbo.EnterpriseSnapshot.Denomination;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.CoreMatchers.is;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.security.TestSecurity;
import nl.ctn.asr.onboarding.ConditionalEnricherGatesOnProfile;

/// End-to-end verification of the Review CBE register Enrichment Run (TDR-MARKETPLACE-0097) against the real database,
/// mirroring [KvkEnrichmentRunIT] for Belgium. `startReview` of a BE request dispatches the run strictly **after** the
/// transition commits; the effect is observable as persisted RegisterExtract Evidence and the `register.*` checks
/// flipping PENDING → real outcomes — the BE enricher derives no identifier, so the register facts *are* the whole
/// contribution. The counting stub proves the one-call invariant, and a name match against an **alternative** (French)
/// denomination proves `register.name-match` compares against every register name, not just the first.
@QuarkusTest
@TestProfile(ConditionalEnricherGatesOnProfile.class)
@Tag("requires-database")
class KboEnrichmentRunIT {

    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");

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
    StubCbePublicSearchClient cbe;

    @BeforeEach
    void resetStub() {
        cbe.reset();
    }

    /// The main tracer bullet: start-review triggers the async Review run after commit; the run lands the register
    /// facts, the register checks flip from PENDING, and the whole effect cost exactly ONE paid call — unchanged by
    /// however many evaluations follow. The intake legal name is the register's FRENCH (alternative) name, so name-match
    /// is SATISFIED only because it considers every denomination.
    @Test
    void submit_beRequest_asyncRunLandsRegisterFactsWithExactlyOneCall() {
        var kboNumber = uniqueNumber();
        var requestId = seedSubmitted(kboNumber, StubCbePublicSearchClient.DEFAULT_FRENCH_NAME);

        var before = evaluate(requestId);
        submitAsOwner(requestId);
        fixtures.awaitEnrichmentSettled();
        assertThat(outcomeOf(evaluate(requestId), "register.active") != CheckOutcome.PENDING)
                .as("async Review run records register Evidence").isTrue();

        var after = evaluate(requestId);
        assertThat(outcomeOf(before, "register.active")).isEqualTo(CheckOutcome.PENDING);
        assertThat(outcomeOf(before, "register.name-match")).isEqualTo(CheckOutcome.PENDING);
        assertThat(outcomeOf(after, "register.active")).isEqualTo(CheckOutcome.SATISFIED);
        // Intake "Test SA Donald BE" is the FRENCH 001 alternative — matching it proves name-match spans all names.
        assertThat(outcomeOf(after, "register.name-match")).isEqualTo(CheckOutcome.SATISFIED);

        var run = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(run.status()).isEqualTo("SUCCEEDED");
        assertThat(run.trigger()).isEqualTo("REVIEW");

        // One-call proof: everything after the run — evaluations, run-report reads — is offline.
        evaluate(requestId);
        evaluate(requestId);
        service.latestEnrichmentRun(requestId);
        assertThat(cbe.invocations()).isEqualTo(1);
    }

    /// A name matching NONE of the register denominations is a real discrepancy — FAILED, surfaced to the admin,
    /// never blocking.
    @Test
    void submit_intakeNameMatchesNoDenomination_nameMatchFailed() {
        var requestId = seedSubmitted(uniqueNumber(), "Totally Different NV");

        submitAsOwner(requestId);
        fixtures.awaitEnrichmentSettled();
        assertThat(outcomeOf(evaluate(requestId), "register.name-match") != CheckOutcome.PENDING)
                .as("async run records register Evidence").isTrue();

        assertThat(outcomeOf(evaluate(requestId), "register.name-match")).isEqualTo(CheckOutcome.FAILED);
    }

    /// A discontinued enterprise (a past cessation date) fails `register.active` — surfaced as an admin checklist item,
    /// never an auto-reject.
    @Test
    void submit_ceasedEnterprise_registerActiveFailed() {
        var kboNumber = uniqueNumber();
        var requestId = seedSubmitted(kboNumber, "Gestopte Onderneming");
        cbe.respondWith(kboNumber, new EnterpriseSnapshot(kboNumber,
                List.of(new Denomination("001", "nl", "Gestopte Onderneming")), null, LocalDate.of(2011, 3, 23), null,
                null));

        submitAsOwner(requestId);
        fixtures.awaitEnrichmentSettled();
        assertThat(outcomeOf(evaluate(requestId), "register.active") != CheckOutcome.PENDING)
                .as("async run records register Evidence").isTrue();

        assertThat(outcomeOf(evaluate(requestId), "register.active")).isEqualTo(CheckOutcome.FAILED);
    }

    /// A found enterprise with no denomination is archived without an official name instead of failing the run: the
    /// extract lands, so the paid read is not repeated on every later trigger, and `register.name-match` shows the
    /// missing name as a discrepancy for the admin.
    @Test
    void submit_foundEnterpriseWithoutDenomination_archivesExtractAndNameMatchFails() {
        var kboNumber = uniqueNumber();
        var requestId = seedSubmitted(kboNumber, "Whatever BV");
        cbe.respondWith(kboNumber, new EnterpriseSnapshot(kboNumber, List.of(), "Noorderlaan 139, 2030 Antwerpen", null,
                "Besloten Vennootschap", LocalDate.of(1989, 12, 14)));

        submitAsOwner(requestId);
        fixtures.awaitEnrichmentSettled();

        assertThat(outcomeOf(evaluate(requestId), "register.active")).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(outcomeOf(evaluate(requestId), "register.name-match")).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void submit_enterpriseNotFound_runSucceedsRecordingTheAbsence() {
        var requestId = seedSubmitted(StubCbePublicSearchClient.NOT_FOUND_NUMBER, "Whatever BV");

        submitAsOwner(requestId);
        fixtures.awaitEnrichmentSettled();

        assertThat(service.latestEnrichmentRun(requestId).orElseThrow().status()).isEqualTo("SUCCEEDED");
    }

    /// The admin's view of a KBO extract: what the enricher archived comes back through the real read-one endpoint as
    /// the evidence details the review screen renders, with name, legal form, address and start date.
    @Test
    @TestSecurity(user = "admin", roles = "association-admin")
    void submit_kboExtract_adminEvidenceDetailsShowNameLegalFormAddressAndStartDate() {
        var kboNumber = uniqueNumber();
        var requestId = seedSubmitted(kboNumber, "Contargo Road Logistics Belgium");
        cbe.respondWith(kboNumber,
                new EnterpriseSnapshot(kboNumber,
                        List.of(new Denomination("001", "nl", "Contargo Road Logistics Belgium")),
                        "Noorderlaan 139, 2030 Antwerpen", null, "Besloten Vennootschap", LocalDate.of(1989, 12, 14)));

        submitAsOwner(requestId);
        fixtures.awaitEnrichmentSettled();

        given().when().get("/v1/onboarding-requests/{requestId}", requestId).then().statusCode(200)
                .body("identifiers.collectMany { it.evidences }.find { it.type == 'RegisterExtract' }.details.officialName",
                        is("Contargo Road Logistics Belgium"))
                .body("identifiers.collectMany { it.evidences }.find { it.type == 'RegisterExtract' }.details.legalForm",
                        is("Besloten Vennootschap"))
                .body("identifiers.collectMany { it.evidences }.find { it.type == 'RegisterExtract' }.details.address",
                        is("Noorderlaan 139, 2030 Antwerpen"))
                .body("identifiers.collectMany { it.evidences }.find { it.type == 'RegisterExtract' }.details.registrationStartDate",
                        is("1989-12-14"));
    }

    /// The Evaluator stays pure (TDR-CORE-0008 A2): a plain `getAttributeRequirements()` read never spends a paid call.
    @Test
    void evaluate_isPure_spendsNoPaidCall() {
        var requestId = seedSubmitted(uniqueNumber(), "Whatever BV");

        evaluate(requestId);
        evaluate(requestId);

        assertThat(cbe.invocations()).isZero();
    }

    /// The failure path (TDR-CORE-0008): the forced-error number makes the poll throw; the run lands as a persisted
    /// FAILED record (why register data is absent), and the manual "Enrich now" trigger re-runs and succeeds once the
    /// register answers.
    @Test
    void submit_cbePollFails_persistsFailedRunAndManualEnrichRecovers() {
        var requestId = seedSubmitted(StubCbePublicSearchClient.FORCED_ERROR_NUMBER,
                StubCbePublicSearchClient.DEFAULT_OFFICIAL_NAME);

        submitAsOwner(requestId);
        // Submit also runs the Submission-family Enrichment Run synchronously (COMP-410): wait specifically for the
        // async REVIEW-triggered run, not merely "a" record, so this never races the submission run's own record.
        fixtures.awaitEnrichmentSettled();
        assertThat(service.latestEnrichmentRun(requestId).map(r -> "REVIEW".equals(r.trigger())).orElse(false))
                .as("async Review run persists its record").isTrue();

        var failed = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(failed.status()).isEqualTo("FAILED");
        // The outcome is now per assembled enricher (ADR-00030): the KBO step failure surfaces on the run record.
        assertThat(failed.failureReason()).contains("CBE register poll failed");

        // Recovery: the register answers now; the admin's manual re-run succeeds and lands the facts.
        cbe.respondWith(StubCbePublicSearchClient.FORCED_ERROR_NUMBER,
                StubCbePublicSearchClient.defaultSnapshot(StubCbePublicSearchClient.FORCED_ERROR_NUMBER));
        var delta = service.enrichManually(requestId);

        assertThat(delta.isEmpty()).isFalse();
        var recovered = service.latestEnrichmentRun(requestId).orElseThrow();
        assertThat(recovered.status()).isEqualTo("SUCCEEDED");
        assertThat(recovered.trigger()).isEqualTo("MANUAL");
        assertThat(outcomeOf(evaluate(requestId), "register.active")).isEqualTo(CheckOutcome.SATISFIED);
    }

    private static final AtomicInteger NUMBER_SEQUENCE = new AtomicInteger();

    /// Process-unique 10-digit KBO number so the partial unique index on open identifiers never collides.
    private static String uniqueNumber() {
        var next = NUMBER_SEQUENCE.incrementAndGet();
        var body = String.format("08%06d", next);
        var checkDigits = 97 - (Integer.parseInt(body) % 97);
        return body + String.format("%02d", checkDigits);
    }

    private UUID seedSubmitted(String kboNumber, String legalName) {
        var request = new OnboardingRequest();
        request.legalName = legalName;
        request.applicantName = "Karel Probe";
        request.applicantEmail = "karel@kbo.example";
        request.applicantUserId = UUID.randomUUID();
        request.intakeCountry = "BE";
        request.street = "Vooruitgangsstraat";
        request.houseNumber = "50";
        request.postalCode = "1210";
        request.city = "Sint-Joost-ten-Node";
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

    /// Submits `requestId` as its own owner, where the Review Enrichment Run now dispatches from (COMP-410).
    private void submitAsOwner(UUID requestId) {
        var owner = QuarkusTransaction.requiringNew().call(() -> repository.findById(requestId).applicantUserId);
        transitions.submit(requestId, new Actor(owner));
    }

    private Evaluation evaluate(UUID requestId) {
        return QuarkusTransaction.requiringNew().call(() -> service.evaluate(repository.findById(requestId)));
    }

    private static CheckOutcome outcomeOf(Evaluation evaluation, String checkId) {
        return evaluation.checks().stream().filter(check -> check.checkId().equals(checkId)).findFirst()
                .orElseThrow(() -> new AssertionError("No check " + checkId + " in " + evaluation.checks())).outcome();
    }
}
