package org.bdinetwork.asr.onboarding;

import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeLifecycleAction;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// A request's Onboarding Decision Attributes over its whole lifecycle (ADR-00032 §1): submit opens one Pending row per
/// declared decision the request does not already hold — the signed terms' row is its own decision's row — the admin's
/// answers and the approve fill move those same rows, and promotion hands them to the Participant. Every assertion reads
/// committed rows back, so only a round trip through Postgres proves it.
@QuarkusTest
@Tag("requires-database")
class DecisionRowsLifecycleIT {

    private static final String SIGNING = "terms-and-conditions-accepted";

    private static final String COMPANY = "valid-registered-company";

    @Inject
    OnboardingTransitions transitions;

    @Inject
    AttributeTransitions attributes;

    @Inject
    OnboardingEnrichment enrichment;

    @Inject
    OnboardingFixtures fixtures;

    private final UUID applicant = UUID.randomUUID();

    private final Actor owner = new Actor(applicant);

    private final Actor admin = new Actor(UUID.randomUUID());

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    void submit_opensOnePendingRowPerDeclaredDecision() {
        var requestId = fixtures.aRequest().withoutSigningAuthority().ownedBy(applicant).in(Status.Created).id;

        transitions.submit(requestId, owner);

        var declared = declaredDecisionIds(requestId);
        assertThat(declared).contains(SIGNING);
        assertThat(attributes.decisionAnswers(requestId)).isEqualTo(allPending(declared));
    }

    @Test
    void resubmit_afterSendBack_keepsTheRowsItHas() {
        var requestId = fixtures.aRequest().withoutSigningAuthority().ownedBy(applicant).in(Status.Created).id;
        transitions.submit(requestId, owner);
        attributes.transitionDecision(requestId, SIGNING, AttributeLifecycleAction.reject, null, admin);
        transitions.sendBack(requestId, admin, "Please attach the deed");

        transitions.resubmit(requestId, owner);

        assertOneLiveRowPerDeclaredDecision(requestId);
        assertThat(attributes.decisionAnswers(requestId)).containsEntry(SIGNING, AttributeWithEvidence.Status.Rejected)
                .containsOnlyKeys(declaredDecisionIds(requestId));
    }

    @Test
    void submit_afterSendBack_keepsTheRowsItHas() {
        var requestId = fixtures.aRequest().withoutSigningAuthority().ownedBy(applicant).in(Status.Created).id;
        transitions.submit(requestId, owner);
        attributes.transitionDecision(requestId, SIGNING, AttributeLifecycleAction.reject, null, admin);
        transitions.sendBack(requestId, admin, "Please attach the deed");

        transitions.submit(requestId, owner);

        assertOneLiveRowPerDeclaredDecision(requestId);
        assertThat(attributes.decisionAnswers(requestId)).containsEntry(SIGNING, AttributeWithEvidence.Status.Rejected)
                .containsOnlyKeys(declaredDecisionIds(requestId));
    }

    @Test
    void answeringASubmittedRequest_movesTheRowSubmitOpened() {
        var requestId = submitted();

        attributes.transitionDecision(requestId, SIGNING, AttributeLifecycleAction.reject, null, admin);
        attributes.transitionDecision(requestId, COMPANY, AttributeLifecycleAction.verify, "Checked by hand", admin);

        assertThat(attributes.decisionAnswers(requestId)).containsEntry(SIGNING, AttributeWithEvidence.Status.Rejected)
                .containsEntry(COMPANY, AttributeWithEvidence.Status.Verified);
        assertOneLiveRowPerDeclaredDecision(requestId);
        assertThat(fixtures.decisionAnswerAttribution(requestId, SIGNING))
                .isEqualTo(new OnboardingFixtures.DecisionAnswerAttribution(applicant, admin.sub()));
    }

    @Test
    void approve_movesTheStillPendingRowsToVerified_andWritesNoRow() {
        var requestId = submitted();
        attributes.transitionDecision(requestId, COMPANY, AttributeLifecycleAction.verify, "Checked by hand", admin);

        transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_OVERRIDING_SIGNING_AUTHORITY);

        var answers = attributes.decisionAnswers(requestId);
        assertThat(answers).containsEntry(COMPANY, AttributeWithEvidence.Status.Verified);
        assertThat(answers).containsOnlyKeys(declaredDecisionIds(requestId)).doesNotContainValue(
                AttributeWithEvidence.Status.Pending);
        assertOneLiveRowPerDeclaredDecision(requestId);
        assertThat(fixtures.decisionAttributeRowCount(requestId)).isEqualTo(declaredDecisionIds(requestId).size());
    }

    @Test
    void reject_leavesThePendingRowsPending() {
        var requestId = submitted();

        transitions.reject(requestId, admin, "Deed of incorporation does not name the applicant");

        assertThat(attributes.decisionAnswers(requestId)).isEqualTo(allPending(declaredDecisionIds(requestId)));
        assertThat(fixtures.decisionAttributeRowCount(requestId)).isEqualTo(declaredDecisionIds(requestId).size());
    }

    @Test
    void approve_handsEveryDecisionRowAndTheSignedTermsToTheParticipant() {
        var requestId = submitted();

        var participantId = transitions
                .approve(requestId, admin, OnboardingFixtures.APPROVE_OVERRIDING_SIGNING_AUTHORITY)
                .participantId();

        assertThat(fixtures.participantDecisionAttributeTypes(participantId))
                .containsExactlyInAnyOrderElementsOf(declaredDecisionIds(requestId));
        assertThat(fixtures.participantSignedTermsSnapshot(participantId).id())
                .isEqualTo(fixtures.requestSignedTermsSnapshot(requestId).id());
    }

    @Test
    void approve_byAnotherAdmin_keepsTheAnsweringAdminOnTheRowTheParticipantHolds() {
        var requestId = submitted();
        var approvingAdmin = new Actor(UUID.randomUUID());
        attributes.transitionDecision(requestId, SIGNING, AttributeLifecycleAction.verify, "Signed in person", admin);

        var participantId = transitions
                .approve(requestId, approvingAdmin, OnboardingFixtures.APPROVE_OVERRIDING_SIGNING_AUTHORITY)
                .participantId();

        assertThat(fixtures.participantDecisionAnswerAttribution(participantId, SIGNING))
                .isEqualTo(new OnboardingFixtures.DecisionAnswerAttribution(applicant, admin.sub()));
        assertThat(fixtures.participantDecisionAnswerAttribution(participantId, COMPANY).updatedBy())
                .as("the row approve filled").isEqualTo(approvingAdmin.sub());
    }

    /// A request the applicant has submitted through the real verb, so its decision rows are the ones submit opened.
    private UUID submitted() {
        var requestId = fixtures.aRequest().withoutSigningAuthority().ownedBy(applicant).in(Status.Created).id;
        transitions.submit(requestId, owner);
        return requestId;
    }

    private void assertOneLiveRowPerDeclaredDecision(UUID requestId) {
        var declared = declaredDecisionIds(requestId);
        assertThat(declared).isNotEmpty().allSatisfy(
                decisionId -> assertThat(fixtures.countLiveDecisionAttributes(requestId, decisionId)).isEqualTo(1));
    }

    private Set<String> declaredDecisionIds(UUID requestId) {
        return fixtures.withRequest(requestId, enrichment::declaredDecisionIds);
    }

    private static Map<String, AttributeWithEvidence.Status> allPending(Set<String> decisionIds) {
        return decisionIds.stream()
                .collect(Collectors.toMap(Function.identity(), decisionId -> AttributeWithEvidence.Status.Pending));
    }
}
