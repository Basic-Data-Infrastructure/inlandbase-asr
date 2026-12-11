package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;

/// Verifies the ADR-00026 Enrichment Run trigger points on the real transition path (prior art
/// [OnboardingTransitionsTest]), reshaped by ADR-00030 to trigger families: the Submission-family run fires
/// **synchronously** on `resubmit`, and the review-start trigger point resolves a ReviewEnricher — a no-op for `QX`,
/// which has only a Submission-family sentinel. A test-only [SentinelFreeEnricher] for the sentinel country `QX` makes
/// the submit run observable without touching any real NL/BE/DE evaluator.
@QuarkusTest
@Tag("requires-database")
class OnboardingEnrichmentTriggerTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Test
    void resubmit_freeTriggerFires_derivesSentinelEuidSynchronously() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed(Status.SentBack, owner.sub());

        transitions.resubmit(requestId, owner);

        var reloaded = reload(requestId);
        assertThat(reloaded.status()).isEqualTo(Status.NeedsReview);
        assertThat(reloaded.legalEntityIdentifiersViaJoin()).extracting(identifier -> identifier.identifierUri)
                .contains(SentinelFreeEnricher.SENTINEL_EUID);
    }

    /// COMP-410 folded the admin's `startReview` claim step into `submit`: the same act now runs the Submission-family
    /// run synchronously (deriving the sentinel EUID, as
    /// [#resubmit_freeTriggerFires_derivesSentinelEuidSynchronously] proves for resubmit) and dispatches the
    /// Review-family trigger point asynchronously after commit — a no-op for `QX`, which has no ReviewEnricher
    /// registered (ADR-00030 trigger-family resolution).
    @Test
    void submit_ownedRequest_derivesSentinelEuidSynchronouslyAndReachesNeedsReview() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed(Status.InProgress, owner.sub());

        transitions.submit(requestId, owner);

        var reloaded = reload(requestId);
        assertThat(reloaded.status()).isEqualTo(Status.NeedsReview);
        assertThat(reloaded.legalEntityIdentifiersViaJoin()).extracting(identifier -> identifier.identifierUri)
                .contains(SentinelFreeEnricher.SENTINEL_EUID);
    }

    /// Process-unique KvK number per seeded row: the partial unique index `uq_onboarding_open_identifier` rejects two
    /// open rows sharing one identifier, so a fresh number keeps this suite isolated
    /// (mirrors [OnboardingTransitionsTest]).
    private static final AtomicInteger KVK_SEQUENCE = new AtomicInteger();

    private UUID seed(Status target, UUID applicantUserId) {
        var request = new OnboardingRequest();
        request.legalName = "Sentinel B.V.";
        request.applicantName = "Zoe Zenith";
        request.applicantEmail = "zoe@sentinel.example";
        request.applicantUserId = applicantUserId;
        request.intakeCountry = SentinelFreeEnricher.SENTINEL_COUNTRY;
        request.street = "Kade";
        request.houseNumber = "5";
        request.postalCode = "1011AB";
        request.city = "Amsterdam";
        request.submittedAt = Instant.now();
        var signedTerms = new OnboardingDecisionAttribute();
        signedTerms.type = OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED;
        request.addDecisionAttribute(signedTerms);

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(KVK, String.format("77%06d", KVK_SEQUENCE.incrementAndGet()));
        identifier.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(identifier);

        OnboardingLifecycleSeed.driveTo(request, target);
        QuarkusTransaction.requiringNew().run(() -> {
            request.legalEntityIdentifiersViaJoin().forEach(identifierRepository::persist);
            repository.persist(request);
        });
        return request.id;
    }

    private OnboardingRequest reload(UUID requestId) {
        return QuarkusTransaction.requiringNew().call(() -> {
            var request = repository.findByIdOptional(requestId).orElseThrow();
            request.legalEntityIdentifiersViaJoin().size(); // initialise the lazy collection inside the session
            return request;
        });
    }
}
