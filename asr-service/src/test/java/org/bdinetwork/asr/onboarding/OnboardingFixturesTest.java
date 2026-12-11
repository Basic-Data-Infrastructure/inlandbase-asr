package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.entry;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;

/// Proves each promise of the [OnboardingFixtures] seam: every lifecycle state is seedable in one line, the persisted
/// row carries the requested identifiers and owner, and the read-back and wipe surfaces see what was seeded — so the
/// DB-backed onboarding tests can fixture without touching `onboarding.internal.persistence` themselves.
@QuarkusTest
@Tag("requires-database")
class OnboardingFixturesTest {

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    AttributeTransitions attributes;

    @Inject
    OnboardingEnrichment enrichment;

    @Inject
    OnboardingTransitions transitions;

    @Test
    void aRequest_withDefaults_persistsNlDraftWithVerifiedIdentifier() {
        var seeded = fixtures.aRequest().in(Status.Created);

        var reloaded = fixtures.reload(seeded.id);
        assertThat(reloaded.status()).isEqualTo(Status.Created);
        assertThat(reloaded.submittedAt).as("a draft has no submission yet (COMP-252)").isNull();
        assertThat(reloaded.intakeCountry).isEqualTo("NL");
        assertThat(reloaded.legalName).isNotBlank();
        assertThat(reloaded.legalEntityIdentifiersViaJoin()).singleElement().satisfies(identifier -> {
            assertThat(identifier.identifierUri.scheme()).isEqualTo(SCHEME_0106);
            assertThat(identifier.validationStatus).isEqualTo(AttributeWithEvidence.Status.Verified);
        });
    }

    @ParameterizedTest
    @EnumSource(Status.class)
    void aRequest_in_reachesEveryLifecycleState(Status target) {
        var seeded = fixtures.aRequest().in(target);

        var reloaded = fixtures.reload(seeded.id);
        assertThat(reloaded.status()).isEqualTo(target);
        if (target == Status.Created || target == Status.InProgress) {
            assertThat(reloaded.submittedAt).as("a pre-submit state has no submission yet").isNull();
        } else {
            assertThat(reloaded.submittedAt).as("every state from NeedsReview on passed through submit").isNotNull();
        }
    }

    /// A seed past submit holds what the real submit leaves behind — one `Pending` decision row per declared decision —
    /// so a test seeding through here does not bypass that write; a pre-submit seed holds only the row its
    /// signature wrote.
    @ParameterizedTest
    @EnumSource(value = Status.class, mode = EnumSource.Mode.EXCLUDE, names = { "Approved", "Archived" })
    void aRequest_in_holdsThePendingDecisionRowsSubmitOpens(Status target) {
        var seeded = fixtures.aRequest().in(target);

        var answers = attributes.decisionAnswers(seeded.id);
        if (target == Status.Created || target == Status.InProgress) {
            assertThat(answers).as("a pre-submit state holds only the signed terms' row").containsOnly(
                    entry(OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED,
                            AttributeWithEvidence.Status.Pending));
        } else {
            var declared = fixtures.withRequest(seeded.id, enrichment::declaredDecisionIds);
            assertThat(declared).isNotEmpty();
            assertThat(answers.keySet()).containsExactlyInAnyOrderElementsOf(declared);
            assertThat(answers.values()).containsOnly(AttributeWithEvidence.Status.Pending);
        }
    }

    /// A terminal seed holds the decision rows the real verb leaves: approve fills every unanswered one to `Verified`,
    /// reject keeps them `Pending`. An Archived seed carries the approved shape.
    @ParameterizedTest
    @EnumSource(value = Status.class, names = { "Approved", "Archived", "Declined" })
    void aRequest_inATerminalState_holdsTheDecisionRowsTheRealVerbLeaves(Status target) {
        var seeded = fixtures.aRequest().in(target);
        var decided = fixtures.aRequest().ownedBy(UUID.randomUUID()).in(Status.NeedsReview).id;
        var admin = new Actor(UUID.randomUUID());
        if (target == Status.Declined) {
            transitions.reject(decided, admin, "Deed of incorporation does not name the applicant");
        } else {
            transitions.approve(decided, admin, OnboardingFixtures.APPROVE_WITH_REASON);
        }

        assertThat(attributes.decisionAnswers(seeded.id)).isNotEmpty()
                .isEqualTo(attributes.decisionAnswers(decided));
    }

    @Test
    void aRequest_ownedBy_stampsTheApplicant() {
        var owner = UUID.randomUUID();

        var seeded = fixtures.aRequest().ownedBy(owner).in(Status.SentBack);

        assertThat(fixtures.reload(seeded.id).applicantUserId).isEqualTo(owner);
    }

    @Test
    void aRequest_customIdentifier_replacesTheDefaultOne() {
        var rsin = new SchemeUri("urn:bdi:legal-id:rsin");

        var seeded = fixtures.aRequest().identifier(rsin, "857724694", AttributeWithEvidence.Status.Pending)
                .in(Status.NeedsReview);

        assertThat(fixtures.reload(seeded.id).legalEntityIdentifiersViaJoin()).singleElement().satisfies(identifier -> {
            assertThat(identifier.identifierUri).isEqualTo(new IdentifierUri(rsin, "857724694"));
            assertThat(identifier.validationStatus).isEqualTo(AttributeWithEvidence.Status.Pending);
        });
    }

    @Test
    void aRequest_withoutIdentifier_persistsNoIdentifierAtAll() {
        var seeded = fixtures.aRequest().withoutIdentifier().in(Status.NeedsReview);

        assertThat(fixtures.reload(seeded.id).legalEntityIdentifiersViaJoin()).isEmpty();
    }

    @Test
    void aRequest_decisionNote_landsOnThePersistedRow() {
        var seeded = fixtures.aRequest().decisionNote("Upload a readable extract").in(Status.SentBack);

        assertThat(fixtures.reload(seeded.id).lastDecisionNote).isEqualTo("Upload a readable extract");
    }

    @Test
    void requestCountFor_countsTheRequestsCarryingThatIdentifier() {
        var shared = new IdentifierUri(SCHEME_0106, OnboardingFixtures.uniqueKvkNumber());
        var before = fixtures.requestCountFor(shared);

        fixtures.aRequest().identifier(shared.scheme(), shared.value(), AttributeWithEvidence.Status.Verified)
                .in(Status.NeedsReview);
        fixtures.aRequest().identifier(shared.scheme(), shared.value(), AttributeWithEvidence.Status.Verified)
                .in(Status.Declined);

        assertThat(fixtures.requestCountFor(shared)).isEqualTo(before + 2);
    }

    @Test
    void evidenceCountFor_freshSeed_hasNoEvidenceYet() {
        var seeded = fixtures.aRequest().withoutRegisterExtract().withoutVerificationOnFile().in(Status.NeedsReview);

        assertThat(fixtures.evidenceCountFor(seeded.id)).isZero();
    }

    @Test
    void deleteAllOnboardingData_leavesNoActiveRequests() {
        fixtures.aRequest().in(Status.NeedsReview);
        fixtures.aRequest().in(Status.NeedsReview);

        fixtures.deleteAllOnboardingData();

        assertThat(fixtures.activeRequestsOldestFirst()).isEmpty();
    }

    @Test
    void uniqueKvkNumber_mintsDistinctEightDigitNumbers() {
        var first = OnboardingFixtures.uniqueKvkNumber();
        var second = OnboardingFixtures.uniqueKvkNumber();

        assertThat(first).matches("\\d{8}").isNotEqualTo(second);
    }

    /// Pins the unsign-then-resign shape `uq_participant_decision_attribute_live` allows: a soft-deleted join
    /// coexisting with a live one for the same Participant. The join's own `deleted` tracks the attribute's, so the
    /// second seed does not collide with the first on the partial unique index.
    @Test
    void attachSignedTermsAndConditions_deletedJoinThenLiveOne_bothPersist() {
        var participantId = fixtures.persistBareParticipant();

        QuarkusTransaction.requiringNew()
                .run(() -> fixtures.attachSignedTermsAndConditions(fixtures.reloadParticipant(participantId),
                        AttributeWithEvidence.Status.Verified, true));
        var liveAttributeId = QuarkusTransaction.requiringNew()
                .call(() -> fixtures.attachSignedTermsAndConditions(fixtures.reloadParticipant(participantId),
                        AttributeWithEvidence.Status.Verified, false));

        var snapshot = fixtures.participantSignedTermsSnapshot(participantId);
        assertThat(snapshot.id()).isEqualTo(liveAttributeId);
    }

    /// Pins the tiebreak [OnboardingFixtures#signedTermsJoinIsDeleted] needs once two of a request's signed-Terms join
    /// rows share one `createdAt`: `order by createdAt desc` alone leaves Postgres free to return either row for a tie,
    /// so the read needs a second sort key to settle on the live row every time.
    @Test
    void signedTermsJoinIsDeleted_twoJoinsSharingACreationTimestamp_repeatablyReadsTheLiveOne() {
        var requestId = fixtures.aRequest().withoutSignedTermsAndConditions().withoutDecisionRows()
                .in(Status.NeedsReview).id;
        fixtures.seedTiedSignedTermsJoins(requestId, Instant.now());

        for (var attempt = 0; attempt < 5; attempt++) {
            assertThat(fixtures.signedTermsJoinIsDeleted(requestId))
                    .as("attempt %d must keep reading the live row's join, not flip on the tie", attempt).isFalse();
        }
    }
}
