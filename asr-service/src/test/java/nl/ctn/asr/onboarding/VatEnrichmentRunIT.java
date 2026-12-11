package nl.ctn.asr.onboarding;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceAudience;
import org.bdinetwork.asr.attribute.EvidenceService;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.Evaluation;
import org.bdinetwork.asr.onboarding.OnboardingCallback;
import org.bdinetwork.asr.onboarding.OnboardingEnrichment;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.OnboardingTransitions;
import org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.marketplace.asr.onboarding.BeVatEnricher;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;

/// End-to-end verification of the Submission BE VAT Enrichment Run (COMP-191, ADR-00026) against the real database,
/// mirroring [EuidEnrichmentRunIT]. A BE request carrying only the national KBO number is driven through both Submission
/// triggers — intake submit and resubmit — and the run mints the VAT number (`BE` + enterprise number) as an additional
/// identifier recorded as Automatic Evidence; the VAT identifier appears on the request, the observable effect. Also
/// pins the specifics: a mod-97-invalid KBO derives nothing without failing the run, the derived VAT inherits its
/// source's trust, re-running enrichment adds no duplicate, and a plain `getAttributeRequirements()` read stays pure.
@QuarkusTest
@Tag("requires-database")
class VatEnrichmentRunIT {

    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri VAT = new SchemeUri("urn:bdi:legal-id:vat");

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingEnrichment service;

    @Inject
    OnboardingCallback callback;

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Inject
    EvidenceService evidenceService;

    @Test
    void submit_beIntakeWithValidKbo_mintsVatAsAutomaticEvidence() {
        var kbo = uniqueValidKbo();
        var intake = CreateOnboardingReq.builder("Vat Probe", List.of(new IdentifierUri(KBO, kbo)), "Vera Probe")
                .countryCode("BE").intakeCountry("BE").build();

        var requestId = callback.save(intake, "vera@vat.example").id();

        assertThat(identifierUris(requestId)).contains(new IdentifierUri(VAT, "BE" + kbo));
        assertVatRecordedAsAutomaticEvidence(requestId);
    }

    @Test
    void resubmit_beRequestWithValidKbo_mintsVatIdentifierAbsentBeforeAndPresentAfter() {
        var owner = new Actor(UUID.randomUUID());
        var kbo = uniqueValidKbo();
        var requestId = seedChangesRequested(kbo, owner.sub(), AttributeWithEvidence.Status.Pending);

        assertThat(identifierUris(requestId)).noneMatch(uri -> uri.scheme().equals(VAT));
        transitions.resubmit(requestId, owner);

        assertThat(identifierUris(requestId)).contains(new IdentifierUri(VAT, "BE" + kbo), new IdentifierUri(KBO, kbo));
        // The KBO source is Pending, so the derived VAT inherits Pending — a derivation never out-trusts its source
        // (ADR-00026).
        assertThat(vatStatusOf(requestId)).isEqualTo(AttributeWithEvidence.Status.Pending);
        assertVatRecordedAsAutomaticEvidence(requestId);
    }

    /// Research quirk 5: a KBO value whose check digits fail mod-97 must derive nothing — and the Enrichment Run (and
    /// with it the whole resubmit) must still complete, so a typo'd register number never breaks the Submission trigger.
    @Test
    void resubmit_kboFailingMod97_derivesNothingAndRunCompletes() {
        var owner = new Actor(UUID.randomUUID());
        var invalidKbo = uniqueInvalidKbo();
        var requestId = seedChangesRequested(invalidKbo, owner.sub(), AttributeWithEvidence.Status.Pending);

        transitions.resubmit(requestId, owner);

        assertThat(identifierUris(requestId)).noneMatch(uri -> uri.scheme().equals(VAT));
        assertThat(statusOf(requestId)).isEqualTo(Status.NeedsReview);
    }

    /// Source-inherited trust (ADR-00026, COMP-186 prior art): a Verified KBO source yields a Verified VAT derivation.
    @Test
    void resubmit_verifiedKboSource_vatLandsVerified() {
        var owner = new Actor(UUID.randomUUID());
        var kbo = uniqueValidKbo();
        var requestId = seedChangesRequested(kbo, owner.sub(), AttributeWithEvidence.Status.Verified);

        transitions.resubmit(requestId, owner);

        assertThat(identifierUris(requestId)).contains(new IdentifierUri(VAT, "BE" + kbo));
        assertThat(vatStatusOf(requestId)).isEqualTo(AttributeWithEvidence.Status.Verified);
    }

    /// Re-running enrichment is idempotent (COMP-191): the second Submission run re-derives the identical VAT value and
    /// the gatekeeper no-ops instead of stacking a duplicate.
    @Test
    void resubmit_twice_exactlyOneVatIdentifier() {
        var owner = new Actor(UUID.randomUUID());
        var kbo = uniqueValidKbo();
        var requestId = seedChangesRequested(kbo, owner.sub(), AttributeWithEvidence.Status.Pending);

        transitions.resubmit(requestId, owner);
        QuarkusTransaction.requiringNew()
                .run(() -> repository.findById(requestId).transitionTo(Status.SentBack));
        transitions.resubmit(requestId, owner);

        assertThat(identifierUris(requestId)).filteredOn(uri -> uri.scheme().equals(VAT)).hasSize(1);
    }

    /// The Evaluator stays pure (ADR-00026): a plain `getAttributeRequirements()` read must never trigger an enricher,
    /// so a checklist read of a BE request with only the KBO derives no VAT number.
    @Test
    void evaluate_isPure_derivesNoVat() {
        var kbo = uniqueValidKbo();
        var requestId = seedChangesRequested(kbo, UUID.randomUUID(), AttributeWithEvidence.Status.Pending);

        evaluate(requestId);
        evaluate(requestId);

        assertThat(identifierUris(requestId)).noneMatch(uri -> uri.scheme().equals(VAT));
    }

    private static final AtomicInteger NUMBER_SEQUENCE = new AtomicInteger();

    /// Process-unique, mod-97-valid Belgian enterprise number so the partial unique index on open identifiers never
    /// collides. The check digits are computed with the published register rule (`97 - (first 8 digits mod 97)`,
    /// kbo-api-research) — fixture generation only; the mod-97 acceptance itself is pinned against the known-good
    /// literal `0439291125` in `BeVatEnricherTest`.
    private static String uniqueValidKbo() {
        var body = String.format("04%06d", NUMBER_SEQUENCE.incrementAndGet());
        return body + String.format("%02d", 97 - Integer.parseInt(body) % 97);
    }

    /// Process-unique enterprise number whose shape is valid but whose check digits are deliberately off by one.
    private static String uniqueInvalidKbo() {
        var body = String.format("04%06d", NUMBER_SEQUENCE.incrementAndGet());
        var validCheck = 97 - Integer.parseInt(body) % 97;
        return body + String.format("%02d", validCheck == 97 ? 96 : validCheck + 1);
    }

    private UUID seedChangesRequested(String kboNumber, UUID owner, AttributeWithEvidence.Status status) {
        var request = new OnboardingRequest();
        request.legalName = "Vat Probe";
        request.applicantName = "Vera Probe";
        request.applicantEmail = "vera@vat.example";
        request.applicantUserId = owner;
        request.intakeCountry = "BE";
        request.submittedAt = Instant.now();
        OnboardingFixtures.acceptTerms(request);

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(KBO, kboNumber);
        identifier.validationStatus = status;
        request.addIdentifier(identifier);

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

    private Status statusOf(UUID requestId) {
        return QuarkusTransaction.requiringNew().call(() -> repository.findById(requestId).status());
    }

    private AttributeWithEvidence.Status vatStatusOf(UUID requestId) {
        return QuarkusTransaction.requiringNew()
                .call(() -> repository.findById(requestId).legalEntityIdentifiersViaJoin().stream()
                        .filter(identifier -> identifier.identifierUri.scheme().equals(VAT)).findFirst()
                        .orElseThrow().validationStatus);
    }

    /// The derived VAT identifier must land as Evidence with `source = Automatic` and the COMP-191 derivation type —
    /// the acceptance criterion distinguishing an enrichment write from a participant- or admin-supplied fact. A BE
    /// request that also passed through start-review carries a *second* Automatic Evidence on the same VAT identifier —
    /// the keyless VIES VAT-validity verdict (`VatValidation`, COMP-195) — so the derivation is asserted by filtering to
    /// its own type rather than by demanding the identifier's *only* Evidence.
    private void assertVatRecordedAsAutomaticEvidence(UUID requestId) {
        QuarkusTransaction.requiringNew().run(() -> {
            var vat = repository.findById(requestId).legalEntityIdentifiersViaJoin().stream()
                    .filter(identifier -> identifier.identifierUri.scheme().equals(VAT)).findFirst().orElseThrow();
            assertThat(evidenceService.listEvidence(vat, EvidenceAudience.Admin))
                    .filteredOn(evidence -> BeVatEnricher.EVIDENCE_TYPE.equals(evidence.type()))
                    .singleElement()
                    .satisfies(evidence -> assertThat(evidence.source()).isEqualTo(Evidence.Source.Automatic));
        });
    }
}
