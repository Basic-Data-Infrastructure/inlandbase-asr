package nl.ctn.asr.onboarding;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.Evaluation;
import org.bdinetwork.asr.onboarding.EvaluationDelta;
import org.bdinetwork.asr.onboarding.OnboardingEnrichment;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.OnboardingTransitions;
import org.bdinetwork.asr.onboarding.OutcomeChange;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;

/// End-to-end verification of the Submission EUID Enrichment Run (ADR-00026 Phase 2) against the real database. An NL
/// and a BE request carrying only the national identifier are driven through the Submission trigger (resubmit); the run
/// mints the EUID as an additional identifier and the `identifier.euid.verified` check moves not-applicable &rarr;
/// pending — the observable EvaluationDelta. Also pins the load-bearing invariants: a plain `getAttributeRequirements()`
/// read fires no enrichment, and enrichment never overwrites an already-verified national identifier.
@QuarkusTest
@Tag("requires-database")
class EuidEnrichmentRunIT {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri EUID = new SchemeUri("urn:bdi:legal-id:euid");
    private static final String EUID_VERIFIED = "identifier.euid.verified";

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingEnrichment service;

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Test
    void resubmit_nlRequestWithOnlyKvk_mintsEuidAndFlipsEuidVerifiedToPending() {
        var owner = new Actor(UUID.randomUUID());
        var kvk = uniqueNumber();
        var requestId = seedChangesRequested("NL", KVK, kvk, owner.sub(), AttributeWithEvidence.Status.Pending);

        var before = evaluate(requestId);
        transitions.resubmit(requestId, owner);
        var after = evaluate(requestId);

        assertThat(outcomeOf(before, EUID_VERIFIED)).isEqualTo(CheckOutcome.NOT_APPLICABLE);
        assertThat(outcomeOf(after, EUID_VERIFIED)).isEqualTo(CheckOutcome.PENDING);
        assertThat(EvaluationDelta.between(before, after).changes())
                .contains(new OutcomeChange(EUID_VERIFIED, CheckOutcome.NOT_APPLICABLE, CheckOutcome.PENDING));
        assertThat(identifierUris(requestId)).contains(new IdentifierUri(EUID, "NLNHR." + kvk),
                new IdentifierUri(KVK, kvk));
        // The KvK source is Pending, so the derived EUID inherits Pending — a derivation never out-trusts its source
        // (ADR-00026).
        assertThat(euidStatusOf(requestId)).isEqualTo(AttributeWithEvidence.Status.Pending);
    }

    @Test
    void resubmit_beRequestWithOnlyKbo_mintsEuidAndFlipsEuidVerifiedToPending() {
        var owner = new Actor(UUID.randomUUID());
        var kbo = "0" + uniqueNumber() + "9";
        var requestId = seedChangesRequested("BE", KBO, kbo, owner.sub(), AttributeWithEvidence.Status.Pending);

        var before = evaluate(requestId);
        transitions.resubmit(requestId, owner);
        var after = evaluate(requestId);

        assertThat(outcomeOf(before, EUID_VERIFIED)).isEqualTo(CheckOutcome.NOT_APPLICABLE);
        assertThat(outcomeOf(after, EUID_VERIFIED)).isEqualTo(CheckOutcome.PENDING);
        assertThat(identifierUris(requestId))
                .contains(new IdentifierUri(EUID,
                        "BEKBOBCE." + kbo.replaceFirst("^(\\d{4})(\\d{3})(\\d{3})$", "$1.$2.$3")));
    }

    /// The Evaluator stays pure (ADR-00026): a plain `getAttributeRequirements()` read must never trigger an enricher,
    /// so a checklist read of an NL request with only the KvK derives no EUID.
    @Test
    void evaluate_isPure_derivesNoEuid() {
        var kvk = uniqueNumber();
        var requestId = seedChangesRequested("NL", KVK, kvk, UUID.randomUUID(), AttributeWithEvidence.Status.Pending);

        evaluate(requestId);
        evaluate(requestId);

        assertThat(identifierUris(requestId)).noneMatch(uri -> uri.scheme().equals(EUID));
    }

    /// Enrichment adds the EUID under a new scheme and leaves an already-**verified** national identifier untouched
    /// (ADR-00026 verified-identifier lock): the KvK keeps its value and Verified status, and the EUID coexists —
    /// inheriting Verified from its verified source.
    @Test
    void resubmit_verifiedKvk_notOverwritten_euidAddedAlongsideAndInheritsVerified() {
        var owner = new Actor(UUID.randomUUID());
        var kvk = uniqueNumber();
        var requestId = seedChangesRequested("NL", KVK, kvk, owner.sub(), AttributeWithEvidence.Status.Verified);

        transitions.resubmit(requestId, owner);

        QuarkusTransaction.requiringNew().run(() -> {
            var reloaded = repository.findById(requestId);
            var nationalKvk = reloaded.legalEntityIdentifiersViaJoin().stream()
                    .filter(identifier -> identifier.identifierUri.scheme().equals(KVK)).findFirst().orElseThrow();
            assertThat(nationalKvk.identifierUri.value()).isEqualTo(kvk);
            assertThat(nationalKvk.validationStatus).isEqualTo(AttributeWithEvidence.Status.Verified);
            var euid = reloaded.legalEntityIdentifiersViaJoin().stream()
                    .filter(identifier -> identifier.identifierUri.scheme().equals(EUID)).findFirst().orElseThrow();
            assertThat(euid.identifierUri).isEqualTo(new IdentifierUri(EUID, "NLNHR." + kvk));
            assertThat(euid.validationStatus).isEqualTo(AttributeWithEvidence.Status.Verified);
        });
    }

    private static final AtomicInteger NUMBER_SEQUENCE = new AtomicInteger();

    /// Process-unique 8-digit register number so the partial unique index on open identifiers never collides.
    private static String uniqueNumber() {
        return String.format("66%06d", NUMBER_SEQUENCE.incrementAndGet());
    }

    private UUID seedChangesRequested(
            String intakeCountry,
            SchemeUri scheme,
            String number,
            UUID owner,
            AttributeWithEvidence.Status status) {
        var request = new OnboardingRequest();
        request.legalName = "Euid Probe";
        request.applicantName = "Ed Probe";
        request.applicantEmail = "ed@euid.example";
        request.applicantUserId = owner;
        request.intakeCountry = intakeCountry;
        request.street = "Kade"; // NL requires address.line1-present at submitObs=BLOCKS
        request.houseNumber = "5";
        request.postalCode = "1011AB";
        request.city = "Amsterdam";
        request.submittedAt = Instant.now();
        OnboardingFixtures.acceptTerms(request);

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(scheme, number);
        identifier.validationStatus = status;
        request.addIdentifier(identifier);
        OnboardingFixtures.recordMandate(request);

        request.markCreated();
        request.transitionTo(Status.NeedsReview);
        request.transitionTo(Status.SentBack);
        QuarkusTransaction.requiringNew().run(() -> {
            request.legalEntityIdentifiersViaJoin().forEach(identifierRepository::persist);
            repository.persist(request);
        });
        return request.id;
    }

    private Evaluation evaluate(UUID requestId) {
        return QuarkusTransaction.requiringNew().call(() -> service.evaluate(repository.findById(requestId)));
    }

    private List<IdentifierUri> identifierUris(UUID requestId) {
        return QuarkusTransaction.requiringNew()
                .call(() -> repository.findById(requestId).legalEntityIdentifiersViaJoin().stream()
                        .map(identifier -> identifier.identifierUri).toList());
    }

    private AttributeWithEvidence.Status euidStatusOf(UUID requestId) {
        return QuarkusTransaction.requiringNew()
                .call(() -> repository.findById(requestId).legalEntityIdentifiersViaJoin().stream()
                        .filter(identifier -> identifier.identifierUri.scheme().equals(EUID)).findFirst()
                        .orElseThrow().validationStatus);
    }

    private static CheckOutcome outcomeOf(Evaluation evaluation, String checkId) {
        return evaluation.checks().stream().filter(check -> check.checkId().equals(checkId)).findFirst()
                .orElseThrow(() -> new AssertionError("No check " + checkId + " in " + evaluation.checks())).outcome();
    }
}
