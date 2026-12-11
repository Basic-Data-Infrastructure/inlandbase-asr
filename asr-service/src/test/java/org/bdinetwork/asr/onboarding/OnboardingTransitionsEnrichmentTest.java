package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.exceptions.EnrichmentIncompleteException;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;

/// DB-backed test that the transition shell honours the resolved [org.bdinetwork.asr.onboarding.OnboardingEvaluator] on
/// resubmit (ADR-00024): resubmit is blocked when the request's Evaluation has a not-good check at `submitObs=BLOCKS`.
/// For an NL request the [nl.ctn.asr.onboarding.nl.CtnNlOnboardingEvaluator] requires an address line; a country without
/// its own evaluator or an unstamped country falls to the core Default Evaluator, whose universal floor requires at
/// least an identifier (the former fail-open hole is now closed). The real evaluator beans are discovered via CDI.
@QuarkusTest
@Tag("requires-database")
class OnboardingTransitionsEnrichmentTest {

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Test
    void resubmit_nlRequestMissingAddress_blockedAndStaysChangesRequestedWithNamedViolation() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("73145678", "NL", null, owner.sub());

        assertThatThrownBy(() -> transitions.resubmit(requestId, owner))
                .isInstanceOfSatisfying(EnrichmentIncompleteException.class, e -> {
                    assertThat(e.getMessage()).doesNotContain(requestId.toString());
                    assertThat(e.violations()).extracting("field", "key", "message").containsExactly(
                            tuple("address.line1-present", "onboarding.evaluation.address.line1-present",
                                    "Registered office address is present"));
                });

        assertThat(reload(requestId).status()).isEqualTo(Status.SentBack);
    }

    @Test
    void resubmit_nlRequestMissingIdentifierAndAddress_namesBothBlockersAsSeparateEntries() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed(null, "NL", null, owner.sub());

        assertThatThrownBy(() -> transitions.resubmit(requestId, owner))
                .isInstanceOfSatisfying(EnrichmentIncompleteException.class, e -> assertThat(e.violations())
                        .extracting("field")
                        .containsExactly("identifier.present", "address.line1-present", "identifier.alias-scheme"));

        assertThat(reload(requestId).status()).isEqualTo(Status.SentBack);
    }

    /// `identifier.alias-scheme` blocks submit, so an NL intake with two KvK identifiers is refused with a violation
    /// naming the rule in its human-readable form, and stays SentBack.
    @Test
    void resubmit_nlRequestWithTwoKvkIdentifiers_blockedByAliasSchemeWithReadableReason() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("73145001", "NL", "Kade 5", owner.sub(), "73145002");

        assertThatThrownBy(() -> transitions.resubmit(requestId, owner))
                .isInstanceOfSatisfying(EnrichmentIncompleteException.class, e -> assertThat(e.violations())
                        .extracting("field", "message").containsExactly(
                                tuple("identifier.alias-scheme", "Valid registration number for the intake country")));

        assertThat(reload(requestId).status()).isEqualTo(Status.SentBack);
    }

    /// with no identifier of the country's scheme the rule blocks submit too, alongside `identifier.present` when no
    /// identifier is there at all.
    @Test
    void resubmit_nlRequestWithoutKvkIdentifier_blockedByAliasSchemeAndPresence() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed(null, "NL", "Kade 5", owner.sub());

        assertThatThrownBy(() -> transitions.resubmit(requestId, owner))
                .isInstanceOfSatisfying(EnrichmentIncompleteException.class, e -> assertThat(e.violations())
                        .extracting("field").containsExactly("identifier.present", "identifier.alias-scheme"));
    }

    @Test
    void resubmit_nlRequestWithAddress_meetsPolicyAndMovesToUnderReview() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("73245678", "NL", "Kade 5", owner.sub());

        transitions.resubmit(requestId, owner);

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// A country with no dedicated evaluator falls to the core Default Evaluator (ADR-00024). Its universal floor is
    /// met here — an identifier is present and no submit-blocking check fails — so resubmit proceeds to UnderReview. The
    /// dedicated NL evaluator above still wins for NL because it out-ranks the lowest-priority Default catch-all.
    @Test
    void resubmit_countryWithoutOwnEvaluatorWithIdentifier_movesToUnderReview() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("73345678", "ZZ", null, owner.sub());

        transitions.resubmit(requestId, owner);

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// The Default Evaluator closes the former fail-open hole (ADR-00024): a request it judges with no identifier fails
    /// `identifier.present` at `submitObs=BLOCKS`, so resubmit is blocked and the request stays ChangesRequested. Under
    /// the retired permissive policy this same request would have resubmitted freely.
    @Test
    void resubmit_countryWithoutOwnEvaluatorAndNoIdentifier_blockedAndStaysChangesRequested() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed(null, "ZZ", null, owner.sub());

        assertThatThrownBy(() -> transitions.resubmit(requestId, owner)).isInstanceOfSatisfying(
                EnrichmentIncompleteException.class,
                e -> assertThat(e.violations()).extracting("field").containsExactly("identifier.present"));

        assertThat(reload(requestId).status()).isEqualTo(Status.SentBack);
    }

    /// An unstamped country (null `intakeCountry`) normalises to the empty string, which only the Default Evaluator
    /// claims (ADR-00024). Its floor is met here — an identifier is present — so resubmit proceeds to UnderReview. This
    /// is no longer a fail-open bypass: a request without an identifier would be blocked (see the test above).
    @Test
    void resubmit_nullIntakeCountryMeetingFloor_movesToUnderReview() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("73545678", null, null, owner.sub());

        transitions.resubmit(requestId, owner);

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    private OnboardingRequest reload(UUID requestId) {
        return QuarkusTransaction.requiringNew().call(() -> repository.findById(requestId));
    }

    /// Seeds a ChangesRequested request. A null `kvkNumber` seeds a request with **no** identifier, to exercise the
    /// Default Evaluator's `identifier.present` floor.
    private UUID seed(
            @Nullable String kvkNumber,
            @Nullable String intakeCountry,
            @Nullable String addressLine1,
            UUID applicantUserId,
            String... moreKvkNumbers) {
        var request = new OnboardingRequest();
        request.legalName = "Enrichment Probe B.V.";
        request.applicantName = "Erin Enrich";
        request.applicantEmail = "erin@probe.example";
        request.applicantUserId = applicantUserId;
        request.intakeCountry = intakeCountry;
        if (addressLine1 != null) {
            request.street = "Kade";
            request.houseNumber = "5";
            request.postalCode = "1011AB";
            request.city = "Amsterdam";
        }
        request.submittedAt = Instant.now();
        OnboardingFixtures.acceptTerms(request);
        request.markCreated();

        if (kvkNumber != null) {
            var identifier = new org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier();
            identifier.identifierUri = new IdentifierUri(SCHEME_0106, kvkNumber);
            request.addIdentifier(identifier);
        }
        for (var more : moreKvkNumbers) {
            var identifier = new org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier();
            identifier.identifierUri = new IdentifierUri(SCHEME_0106, more);
            request.addIdentifier(identifier);
        }
        OnboardingFixtures.recordMandate(request);

        request.transitionTo(Status.NeedsReview);
        request.transitionTo(Status.SentBack);
        QuarkusTransaction.requiringNew().run(() -> {
            request.legalEntityIdentifiersViaJoin().forEach(identifierRepository::persist);
            repository.persist(request);
        });
        return request.id;
    }
}
