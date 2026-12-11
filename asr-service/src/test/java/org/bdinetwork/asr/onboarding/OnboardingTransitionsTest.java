package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.Set;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.error.OwnershipDeniedException;
import org.bdinetwork.asr.onboarding.dto.EditOnboardingReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.exceptions.EnrichmentIncompleteException;
import org.bdinetwork.asr.onboarding.exceptions.IllegalTransitionException;
import org.bdinetwork.asr.onboarding.exceptions.MarkerAlreadyAppliedException;
import org.bdinetwork.asr.onboarding.exceptions.MarkerNotApplicableException;
import org.bdinetwork.asr.onboarding.exceptions.OnboardingNotEditableException;
import org.bdinetwork.asr.onboarding.exceptions.SendBackBlockedException;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.junit.QuarkusTest;

/// Tests the admin lifecycle verbs of [OnboardingTransitions] against the real database (prior art
/// [OnboardingRequestServiceTest]): each verb's happy path persists atomically and stamps the actor; illegal-from-state
/// moves and a null actor are refused; reject requires a note.
@QuarkusTest
@Tag("requires-database")
class OnboardingTransitionsTest {

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingEditor editor;

    @Inject
    OnboardingFixtures fixtures;

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    private final Actor admin = new Actor(UUID.randomUUID());

    @Test
    void approve_requestInReview_movesToApprovedAndStampsActor() {
        var requestId = seed(Status.NeedsReview);

        transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        var reloaded = reload(requestId);
        assertThat(reloaded.status()).isEqualTo(Status.Approved);
        assertThat(reloaded.reviewedBy).isEqualTo(admin.sub());
    }

    @Test
    void reject_requestInReviewWithNote_movesToDeclinedAndRecordsNote() {
        var requestId = seed(Status.NeedsReview);

        transitions.reject(requestId, admin, "KvK number does not resolve");

        var reloaded = reload(requestId);
        assertThat(reloaded.status()).isEqualTo(Status.Declined);
        assertThat(reloaded.reviewedBy).isEqualTo(admin.sub());
        assertThat(reloaded.lastDecisionNote).isEqualTo("KvK number does not resolve");
    }

    @Test
    void approve_createdRequest_rejectedAsIllegalTransition() {
        var requestId = seed(Status.Created);

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON));
    }

    @Test
    void reject_createdRequest_rejectedAsIllegalTransition() {
        var requestId = seed(Status.Created);

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> transitions.reject(requestId, admin, "note"));
    }

    @Test
    void reject_blankNote_refused() {
        var requestId = seed(Status.NeedsReview);

        assertThatThrownBy(() -> transitions.reject(requestId, admin, "  "))
                .isInstanceOf(IllegalArgumentException.class);

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    @Test
    void supersede_openRequestWithNote_movesToDeclinedAndRecordsNote() {
        var requestId = seed(Status.Created);

        transitions.supersede(requestId, admin, "identifier admitted elsewhere");

        var reloaded = reload(requestId);
        assertThat(reloaded.status()).isEqualTo(Status.Declined);
        assertThat(reloaded.reviewedBy).isEqualTo(admin.sub());
        assertThat(reloaded.lastDecisionNote).isEqualTo("identifier admitted elsewhere");
    }

    @Test
    void supersede_blankNote_refused() {
        var requestId = seed(Status.NeedsReview);

        assertThatThrownBy(() -> transitions.supersede(requestId, admin, " "))
                .isInstanceOf(IllegalArgumentException.class);

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    @Test
    void supersede_alreadyDeclinedRequest_rejectedAsIllegalTransition() {
        var requestId = seed(Status.Declined);

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> transitions.supersede(requestId, admin, "too late"));
    }

    @Test
    void sendBack_requestInReviewWithNote_movesToSentBackAndRecordsNote() {
        var requestId = seed(Status.NeedsReview);

        transitions.sendBack(requestId, admin, "Upload a readable extract");

        var reloaded = reload(requestId);
        assertThat(reloaded.status()).isEqualTo(Status.SentBack);
        assertThat(reloaded.reviewedBy).isEqualTo(admin.sub());
        assertThat(reloaded.reviewedAt).isNotNull();
        assertThat(reloaded.lastDecisionNote).isEqualTo("Upload a readable extract");
    }

    @Test
    void sendBack_nullOrBlankNote_movesToSentBackAndLeavesNoteNull() {
        var requestId1 = seed(Status.NeedsReview);
        var requestId2 = seed(Status.NeedsReview);

        transitions.sendBack(requestId1, admin, null);
        transitions.sendBack(requestId2, admin, "   ");

        var reloaded1 = reload(requestId1);
        assertThat(reloaded1.status()).isEqualTo(Status.SentBack);
        assertThat(reloaded1.reviewedBy).isEqualTo(admin.sub());
        assertThat(reloaded1.reviewedAt).isNotNull();
        assertThat(reloaded1.lastDecisionNote).isNull();

        var reloaded2 = reload(requestId2);
        assertThat(reloaded2.status()).isEqualTo(Status.SentBack);
        assertThat(reloaded2.reviewedBy).isEqualTo(admin.sub());
        assertThat(reloaded2.reviewedAt).isNotNull();
        assertThat(reloaded2.lastDecisionNote).isNull();
    }

    @Test
    void sendBack_notNeedsReview_rejectedAsIllegalTransition() {
        var requestId = seed(Status.Created);

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> transitions.sendBack(requestId, admin, "note"));
    }

    /// Per TDR-CORE-0071 an identifier cannot be edited after submission, so one rejected identifier leaves the
    /// applicant nothing to fix even when the others are verified. Send back is refused, the request stays in review,
    /// and Decline remains the path.
    @Test
    void sendBack_oneRejectedIdentifierAmongVerified_refusedAndStaysInReview() {
        var rejectedKvk = OnboardingFixtures.uniqueKvkNumber();
        var requestId = fixtures.aRequest()
                .identifier(SCHEME_0106, OnboardingFixtures.uniqueKvkNumber(), AttributeWithEvidence.Status.Verified)
                .identifier(SCHEME_0106, rejectedKvk, AttributeWithEvidence.Status.Rejected)
                .in(Status.NeedsReview).id;

        assertThatExceptionOfType(SendBackBlockedException.class)
                .isThrownBy(() -> transitions.sendBack(requestId, admin, "Fix your KvK number"))
                .withMessageContaining(rejectedKvk);

        var reloaded = reload(requestId);
        assertThat(reloaded.status()).isEqualTo(Status.NeedsReview);
        assertThat(reloaded.lastDecisionNote).isNull();
    }

    /// COMP-252: the applicant's explicit submit is what stamps `submittedAt` — intake leaves it null — and no review
    /// decision happened, so the reviewer fields stay untouched.
    @Test
    void submit_byOwnerOfCreatedRequest_movesToNeedsReviewAndStampsSubmittedAt() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.Created, owner.sub());

        transitions.submit(requestId, owner);

        var reloaded = reload(requestId);
        assertThat(reloaded.status()).isEqualTo(Status.NeedsReview);
        assertThat(reloaded.submittedAt).isNotNull();
        assertThat(reloaded.reviewedBy).isNull();
        assertThat(reloaded.reviewedAt).isNull();
    }

    @Test
    void submit_byNonOwner_rejectedAndStaysCreated() {
        var owner = UUID.randomUUID();
        var stranger = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.Created, owner);

        assertThatThrownBy(() -> transitions.submit(requestId, stranger)).isInstanceOf(OwnershipDeniedException.class);

        assertThat(reload(requestId).status()).isEqualTo(Status.Created);
    }

    @Test
    void submit_alreadyInReview_rejectedAsIllegalTransition() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.NeedsReview, owner.sub());

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> transitions.submit(requestId, owner));
    }

    /// A sent-back request is submittable again: the wizard's own Submit works on it, reaching the same review state
    /// [#resubmit_byOwnerOfSentBackRequest_movesToNeedsReview] reaches by the other verb.
    @Test
    void submit_sentBackRequest_movesToNeedsReview() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.SentBack, owner.sub());

        transitions.submit(requestId, owner);

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// Mirrors the resubmit contract: ownership is evaluated before the from-state, so a non-owner probing a request
    /// that is not submittable gets the ownership refusal (403) and learns nothing about the lifecycle position.
    @Test
    void submit_byNonOwnerOfRequestInReview_throwsOwnershipDeniedExceptionNotIllegalTransition() {
        var owner = UUID.randomUUID();
        var stranger = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.NeedsReview, owner);

        assertThatExceptionOfType(OwnershipDeniedException.class)
                .isThrownBy(() -> transitions.submit(requestId, stranger));

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    @Test
    @SuppressWarnings("NullAway") // deliberately violates the non-null actor contract to prove the fail-fast
    void submit_nullActor_rejected() {
        var requestId = seed(Status.Created);

        assertThatThrownBy(() -> transitions.submit(requestId, null)).isInstanceOf(NullPointerException.class);

        assertThat(reload(requestId).status()).isEqualTo(Status.Created);
    }

    @Test
    void resubmit_byOwnerOfSentBackRequest_movesToNeedsReview() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.SentBack, owner.sub());

        transitions.resubmit(requestId, owner);

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    @Test
    void resubmit_byNonOwner_rejectedAndStaysSentBack() {
        var owner = UUID.randomUUID();
        var stranger = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.SentBack, owner);

        assertThatThrownBy(() -> transitions.resubmit(requestId, stranger))
                .isInstanceOf(OwnershipDeniedException.class);

        assertThat(reload(requestId).status()).isEqualTo(Status.SentBack);
    }

    @Test
    void resubmit_requestWithoutOwner_rejected() {
        var requestId = seed(Status.SentBack);

        assertThatThrownBy(() -> transitions.resubmit(requestId, new Actor(UUID.randomUUID())))
                .isInstanceOf(OwnershipDeniedException.class);
    }

    @Test
    void resubmit_notSentBack_rejectedAsIllegalTransition() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.NeedsReview, owner.sub());

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> transitions.resubmit(requestId, owner));
    }

    /// Ownership is evaluated before the from-state, so a non-owner probing a request that happens not to be `SentBack`
    /// is refused with the ownership error (403) and learns nothing about the lifecycle state — a 409 IllegalTransition
    /// here would leak that the request exists and is past `SentBack`. Contrast the owner case above, which legitimately
    /// sees the 409.
    @Test
    void resubmit_byNonOwnerOfRequestNotSentBack_throwsOwnershipDeniedExceptionNotIllegalTransition() {
        var owner = UUID.randomUUID();
        var stranger = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.NeedsReview, owner);

        assertThatExceptionOfType(OwnershipDeniedException.class)
                .isThrownBy(() -> transitions.resubmit(requestId, stranger));

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// The clarification loop is repeatable: admin sends back, requestor resubmits, repeatedly, until a terminal
    /// decision (here, approve).
    @Test
    void sendBackResubmit_multipleRounds_repeatableUntilTerminalDecision() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.NeedsReview, owner.sub());

        for (int round = 0; round < 3; round++) {
            transitions.sendBack(requestId, admin, "round " + round);
            assertThat(reload(requestId).status()).isEqualTo(Status.SentBack);
            transitions.resubmit(requestId, owner);
            assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
        }

        transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);
        assertThat(reload(requestId).status()).isEqualTo(Status.Approved);
    }

    /// The applicant may withdraw from every open state, including NeedsReview where the admin's notification actually
    /// matters (COMP-411). The audit record [AuditingOnboardingRequestListener] writes on the fired
    /// [org.bdinetwork.asr.onboarding.internal.OnboardingStatusChangedEvent] is the "admin is notified" mechanism.
    @ParameterizedTest
    @CsvSource({ "Created", "InProgress", "SentBack", "NeedsReview" })
    void cancel_byOwnerFromAnyOpenState_movesToCancelled(Status from) {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedOwned(from, owner.sub());

        transitions.cancel(requestId, owner);

        assertThat(reload(requestId).status()).isEqualTo(Status.Cancelled);
    }

    /// Ownership is checked before the from-state, mirroring resubmit: a non-owner gets the same 403 whichever state
    /// the request sits in and never learns the lifecycle position.
    @ParameterizedTest
    @CsvSource({ "NeedsReview", "Approved" })
    void cancel_byNonOwner_throwsOwnershipDeniedExceptionBeforeAnyStateCheck(Status from) {
        var owner = UUID.randomUUID();
        var stranger = new Actor(UUID.randomUUID());
        var requestId = seedOwned(from, owner);

        assertThatThrownBy(() -> transitions.cancel(requestId, stranger)).isInstanceOf(OwnershipDeniedException.class);

        assertThat(reload(requestId).status()).isEqualTo(from);
    }

    @Test
    void cancel_approvedRequest_rejectedAsIllegalTransition() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.Approved, owner.sub());

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> transitions.cancel(requestId, owner));
    }

    @Test
    void cancel_declinedRequest_rejectedAsIllegalTransition() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.Declined, owner.sub());

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> transitions.cancel(requestId, owner));
    }

    /// [org.bdinetwork.asr.onboarding.internal.OnboardingTransitionsImpl#supersede] is only legal from an open state,
    /// which is why the admission sweep never calls it on a Cancelled sibling in the first place (it reads siblings
    /// through the open-only duplicate query) — calling it directly on one still throws, rather than silently
    /// succeeding, so a future caller cannot mistake Cancelled for a supersedable state.
    @Test
    void supersede_cancelledRequest_rejectedAsIllegalTransition() {
        var requestId = seed(Status.Cancelled);

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> transitions.supersede(requestId, admin, "superseded"));
    }

    /// COMP-572, broadened per COMP-684 review feedback: archive is the admin's soft reject out of any open state — a
    /// real status move through the seam, persisted like every other decision, and reaching a state nothing leaves.
    @ParameterizedTest
    @CsvSource({ "Created", "InProgress", "SentBack", "NeedsReview" })
    void archive_anyOpenState_movesStatusToArchived(Status from) {
        var requestId = seed(from);

        transitions.archive(requestId, admin);

        assertThat(reload(requestId).status()).isEqualTo(Status.Archived);
    }

    /// A wrong from-state is refused as an illegal transition, the same refusal `reject` gives — no marker exception
    /// survives on this verb, since there is no marker left to be already applied.
    @ParameterizedTest
    @CsvSource({ "Approved", "Declined", "Cancelled", "Archived" })
    void archive_anyTerminalState_rejectedAsIllegalTransitionAndLeavesStatusUntouched(Status from) {
        var requestId = seed(from);

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> transitions.archive(requestId, admin));

        assertThat(reload(requestId).status()).isEqualTo(from);
    }

    /// Archiving twice is refused for the reason that now covers it: the first archive already left review, so the
    /// second has no legal from-state. This is COMP-479's double-archive defect, re-guarded by the topology itself.
    @Test
    void archive_alreadyArchived_rejectedAsIllegalTransition() {
        var requestId = seed(Status.NeedsReview);
        transitions.archive(requestId, admin);

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> transitions.archive(requestId, admin));

        assertThat(reload(requestId).status()).isEqualTo(Status.Archived);
    }

    /// Delete is permanent and refused on anything but a request whose status is `Archived`, so it is always the second
    /// of two separately confirmed admin actions.
    @Test
    void delete_archivedRequest_setsDeleted() {
        var requestId = seed(Status.NeedsReview);
        transitions.archive(requestId, admin);

        transitions.delete(requestId, admin);

        assertThat(reload(requestId).deleted).isTrue();
    }

    /// `Declined` in particular must not be deletable: it is the record a later re-application's evaluator warning is
    /// meant to read, so erasing it in one step would erase the very distinction COMP-572 introduced.
    @ParameterizedTest
    @CsvSource({ "Created", "InProgress", "SentBack", "NeedsReview", "Approved", "Declined", "Cancelled" })
    void delete_anyStatusButArchived_rejectedAsMarkerNotApplicableAndLeavesRequestUndeleted(Status from) {
        var requestId = seed(from);

        assertThatExceptionOfType(MarkerNotApplicableException.class)
                .isThrownBy(() -> transitions.delete(requestId, admin));

        assertThat(reload(requestId).deleted).isFalse();
    }

    /// COMP-413: flag/unflag are legal on any status and never move `status` itself.
    @ParameterizedTest
    @CsvSource({ "Created", "InProgress", "SentBack", "NeedsReview", "Approved", "Declined", "Cancelled", "Archived" })
    void flag_anyStatus_stampsMarkerAndLeavesStatusUntouched(Status from) {
        var requestId = seed(from);

        transitions.flag(requestId, admin, "Needs a second look");

        var reloaded = reload(requestId);
        assertThat(reloaded.isFlagged()).isTrue();
        assertThat(reloaded.flaggedReason).isEqualTo("Needs a second look");
        assertThat(reloaded.flaggedBy).isEqualTo(admin.sub());
        assertThat(reloaded.status()).isEqualTo(from);
    }

    @Test
    void flag_blankReason_rejectedAsIllegalArgument() {
        var requestId = seed(Status.NeedsReview);

        assertThatThrownBy(() -> transitions.flag(requestId, admin, " ")).isInstanceOf(IllegalArgumentException.class);

        assertThat(reload(requestId).isFlagged()).isFalse();
    }

    @Test
    void flag_alreadyFlagged_rejectedAsMarkerAlreadyApplied() {
        var requestId = seed(Status.NeedsReview);
        transitions.flag(requestId, admin, "First reason");

        assertThatExceptionOfType(MarkerAlreadyAppliedException.class)
                .isThrownBy(() -> transitions.flag(requestId, admin, "Second reason"));

        assertThat(reload(requestId).flaggedReason).isEqualTo("First reason");
    }

    @Test
    void unflag_flaggedRequest_clearsMarkerAndLeavesStatusUntouched() {
        var requestId = seed(Status.NeedsReview);
        transitions.flag(requestId, admin, "Some reason");

        transitions.unflag(requestId, admin);

        var reloaded = reload(requestId);
        assertThat(reloaded.isFlagged()).isFalse();
        assertThat(reloaded.status()).isEqualTo(Status.NeedsReview);
    }

    @Test
    void unflag_notFlagged_rejectedAsMarkerAlreadyApplied() {
        var requestId = seed(Status.NeedsReview);

        assertThatExceptionOfType(MarkerAlreadyAppliedException.class)
                .isThrownBy(() -> transitions.unflag(requestId, admin));
    }

    /// COMP-415: a reminder is legal on any live (open) status, never moves `status`.
    @ParameterizedTest
    @CsvSource({ "Created", "InProgress", "SentBack", "NeedsReview" })
    void sendReminder_liveStatus_stampsMarkerAndLeavesStatusUntouched(Status from) {
        var requestId = seed(from);

        transitions.sendReminder(requestId, admin, OnboardingReminderType.ACTIVATE_ACCOUNT);

        var reloaded = reload(requestId);
        assertThat(reloaded.lastReminderAt).isNotNull();
        assertThat(reloaded.lastReminderBy).isEqualTo(admin.sub());
        assertThat(reloaded.status()).isEqualTo(from);
    }

    @ParameterizedTest
    @CsvSource({ "Approved", "Declined", "Cancelled" })
    void sendReminder_terminalStatus_rejectedAsNotApplicable(Status from) {
        var requestId = seed(from);

        assertThatExceptionOfType(MarkerNotApplicableException.class)
                .isThrownBy(() -> transitions.sendReminder(requestId, admin, OnboardingReminderType.ACTIVATE_ACCOUNT));

        assertThat(reload(requestId).lastReminderAt).isNull();
    }

    /// COMP-572: a soft-rejected request refuses a reminder for the same reason every other closed one does — its
    /// status. Reached through the real archive verb rather than seeded, so the refusal is proven against a request the
    /// lifecycle actually produced.
    @Test
    void sendReminder_archivedRequest_rejectedAsNotApplicable() {
        var requestId = seed(Status.NeedsReview);
        transitions.archive(requestId, admin);

        assertThatExceptionOfType(MarkerNotApplicableException.class)
                .isThrownBy(() -> transitions.sendReminder(requestId, admin, OnboardingReminderType.ACTIVATE_ACCOUNT));

        assertThat(reload(requestId).lastReminderAt).isNull();
    }

    // --- holder confirmation: the owner of a claimed account answers a request filed against their email ---

    @Test
    void confirmHolder_byOwnerOfAwaitingRequest_movesToInProgressAndClearsMarker() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedAwaiting(owner.sub());

        transitions.confirmHolder(requestId, owner);

        var reloaded = reload(requestId);
        assertThat(reloaded.status()).isEqualTo(Status.InProgress);
        assertThat(reloaded.awaitingHolderConfirmation).isFalse();
    }

    @Test
    void confirmHolder_byAnotherUser_isRefusedAndLeavesTheRequestUnchanged() {
        var requestId = seedAwaiting(UUID.randomUUID());

        assertThatThrownBy(() -> transitions.confirmHolder(requestId, new Actor(UUID.randomUUID())))
                .isInstanceOf(OwnershipDeniedException.class);

        var reloaded = reload(requestId);
        assertThat(reloaded.status()).isEqualTo(Status.Created);
        assertThat(reloaded.awaitingHolderConfirmation).isTrue();
    }

    @Test
    void confirmHolder_onRequestNotAwaiting_isRefusedAndLeavesTheRequestUnchanged() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.Created, owner.sub());

        assertThatExceptionOfType(MarkerNotApplicableException.class)
                .isThrownBy(() -> transitions.confirmHolder(requestId, owner));

        assertThat(reload(requestId).status()).isEqualTo(Status.Created);
    }

    @Test
    void declineHolder_byOwnerOfAwaitingRequest_cancelsWithHolderDeclinedReason() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedAwaiting(owner.sub());

        transitions.declineHolder(requestId, owner);

        var reloaded = reload(requestId);
        assertThat(reloaded.status()).isEqualTo(Status.Cancelled);
        assertThat(reloaded.awaitingHolderConfirmation).isFalse();
        assertThat(reloaded.cancellationReason).isEqualTo(OnboardingRequest.CancellationReason.HolderDeclined);
    }

    /// Withdrawing an awaiting request is the holder's refusal: no terminal request keeps the marker, and the reason
    /// tells it apart from a filer's withdrawal.
    @Test
    void cancel_byOwnerOfAwaitingRequest_clearsMarkerAndRecordsHolderDeclined() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedAwaiting(owner.sub());

        transitions.cancel(requestId, owner);

        var reloaded = reload(requestId);
        assertThat(reloaded.status()).isEqualTo(Status.Cancelled);
        assertThat(reloaded.awaitingHolderConfirmation).isFalse();
        assertThat(reloaded.cancellationReason).isEqualTo(OnboardingRequest.CancellationReason.HolderDeclined);
    }

    /// A withdrawal records no reason, which is what tells it apart from a holder decline.
    @Test
    void cancel_byApplicant_recordsNoCancellationReason() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.Created, owner.sub());

        transitions.cancel(requestId, owner);

        assertThat(reload(requestId).cancellationReason).isNull();
    }

    @Test
    void declineHolder_byAnotherUser_isRefusedAndLeavesTheRequestUnchanged() {
        var requestId = seedAwaiting(UUID.randomUUID());

        assertThatThrownBy(() -> transitions.declineHolder(requestId, new Actor(UUID.randomUUID())))
                .isInstanceOf(OwnershipDeniedException.class);

        assertThat(reload(requestId).status()).isEqualTo(Status.Created);
    }

    @Test
    void declineHolder_onRequestNotAwaiting_isRefusedAndLeavesTheRequestUnchanged() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.InProgress, owner.sub());

        assertThatExceptionOfType(MarkerNotApplicableException.class)
                .isThrownBy(() -> transitions.declineHolder(requestId, owner));

        assertThat(reload(requestId).status()).isEqualTo(Status.InProgress);
    }

    @Test
    void submit_onAwaitingRequest_isRefusedAndLeavesTheRequestUnchanged() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedAwaiting(owner.sub());

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> transitions.submit(requestId, owner));

        var reloaded = reload(requestId);
        assertThat(reloaded.status()).isEqualTo(Status.Created);
        assertThat(reloaded.awaitingHolderConfirmation).isTrue();
    }

    @Test
    void loadEditableOwned_onAwaitingRequest_isRefused() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedAwaiting(owner.sub());

        assertThatExceptionOfType(OnboardingNotEditableException.class)
                .isThrownBy(() -> transitions.loadEditableOwned(requestId, owner))
                .withMessageContaining("account holder");
    }

    @Test
    void edit_onAwaitingRequest_isRefusedAndLeavesTheRequestUnchanged() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedAwaiting(owner.sub());
        var before = reload(requestId);
        var edit = new EditOnboardingReq("Changed Legal Name B.V.", "Changed Applicant", "Changedstraat", "99", null,
                "9999ZZ", "Changedam", "NL", false, null, null, null, null);

        assertThatExceptionOfType(OnboardingNotEditableException.class)
                .isThrownBy(() -> editor.edit(requestId, owner, edit));

        var reloaded = reload(requestId);
        assertThat(reloaded.status()).isEqualTo(Status.Created);
        assertThat(reloaded.awaitingHolderConfirmation).isTrue();
        assertThat(reloaded.legalName).isEqualTo(before.legalName).isNotEqualTo(edit.legalName());
        assertThat(reloaded.applicantName).isEqualTo(before.applicantName).isNotEqualTo(edit.applicantName());
        assertThat(reloaded.street).isEqualTo(before.street).isNotEqualTo(edit.street());
        assertThat(reloaded.city).isEqualTo(before.city).isNotEqualTo(edit.city());
    }

    @Test
    void loadEditableOwned_afterConfirm_isAllowed() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedAwaiting(owner.sub());
        transitions.confirmHolder(requestId, owner);

        assertThat(transitions.loadEditableOwned(requestId, owner).id).isEqualTo(requestId);
    }

    /// An NL request with no matched eHerkenning evidence and no mandate on file is refused at submit, by name, and
    /// stays where it was.
    @Test
    void submit_nlRequestWithoutVerificationOnFile_refusedByNameAndStaysPut() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = fixtures.aRequest().ownedBy(owner.sub()).withoutVerificationOnFile().in(Status.InProgress).id;

        assertThatThrownBy(() -> transitions.submit(requestId, owner))
                .isInstanceOfSatisfying(EnrichmentIncompleteException.class, e -> assertThat(e.violations())
                        .extracting("field").containsExactly("verification.on-file"));

        assertThat(reload(requestId).status()).isEqualTo(Status.InProgress);
    }

    @Test
    void submit_nlRequestWithMatchedEherkenning_succeeds() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = fixtures.aRequest().ownedBy(owner.sub()).withoutVerificationOnFile()
                .withEvidence("EHerkenning", Evidence.Source.Automatic, Evidence.Status.Approved)
                .in(Status.InProgress).id;

        transitions.submit(requestId, owner);

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// The latest eHerkenning evidence decides: a matched round that a later mismatch followed is no verification.
    @Test
    void submit_nlRequestWhoseLatestEherkenningIsMismatched_refusedByNameAndStaysPut() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedMatchedThenMismatchedEherkenning(owner.sub(), Status.InProgress);

        assertThatThrownBy(() -> transitions.submit(requestId, owner))
                .isInstanceOfSatisfying(EnrichmentIncompleteException.class, e -> assertThat(e.violations())
                        .extracting("field").containsExactly("verification.on-file"));

        assertThat(reload(requestId).status()).isEqualTo(Status.InProgress);
    }

    @Test
    void resubmit_nlRequestWhoseLatestEherkenningIsMismatched_refusedByNameAndStaysSentBack() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedMatchedThenMismatchedEherkenning(owner.sub(), Status.SentBack);

        assertThatThrownBy(() -> transitions.resubmit(requestId, owner))
                .isInstanceOfSatisfying(EnrichmentIncompleteException.class, e -> assertThat(e.violations())
                        .extracting("field").containsExactly("verification.on-file"));

        assertThat(reload(requestId).status()).isEqualTo(Status.SentBack);
    }

    @Test
    void submit_nlRequestWhoseLatestEherkenningIsMatchedAfterAMismatch_succeeds() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = fixtures.aRequest().ownedBy(owner.sub()).withoutVerificationOnFile()
                .withEvidence("EHerkenning", Evidence.Source.Automatic, Evidence.Status.Rejected)
                .in(Status.InProgress).id;
        recordLaterEherkenning(requestId, Evidence.Status.Approved);

        transitions.submit(requestId, owner);

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    @Test
    void submit_nlRequestWithUnflaggedMandate_succeeds() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = fixtures.aRequest().ownedBy(owner.sub()).withoutVerificationOnFile()
                .withEvidence("Mandate", Evidence.Source.ByParticipant, Evidence.Status.Pending)
                .in(Status.InProgress).id;

        transitions.submit(requestId, owner);

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// A Rejected mandate that nothing replaced is no verification; once a replacement supersedes it, the live
    /// replacement is what counts.
    @Test
    void submit_nlRequestWhoseOnlyMandateIsRejected_refusedUntilASupersedingReplacement() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = fixtures.aRequest().ownedBy(owner.sub()).withoutVerificationOnFile()
                .withEvidence("Mandate", Evidence.Source.ByParticipant, Evidence.Status.Rejected)
                .in(Status.InProgress).id;

        assertThatThrownBy(() -> transitions.submit(requestId, owner))
                .isInstanceOfSatisfying(EnrichmentIncompleteException.class, e -> assertThat(e.violations())
                        .extracting("field").containsExactly("verification.on-file"));

        fixtures.withRequestDo(requestId, request -> {
            var identifier = request.legalEntityIdentifiersViaJoin().iterator().next();
            var rejected = identifier.getEvidences().stream().filter(evidence -> "Mandate".equals(evidence.type))
                    .findFirst().orElseThrow();
            var replacement = new Evidence();
            replacement.type = "Mandate";
            replacement.source = Evidence.Source.ByParticipant;
            replacement.validationStatus = Evidence.Status.Pending;
            identifier.addEvidence(replacement, Set.of(AttestationType.SIGNATORY));
            rejected.supersededAt = Instant.now();
        });

        transitions.submit(requestId, owner);

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// An Expired mandate is no verification: a submit whose only mandate has lapsed is refused by name.
    @Test
    void submit_nlRequestWhoseOnlyMandateIsExpired_refusedByNameAndStaysPut() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = fixtures.aRequest().ownedBy(owner.sub()).withoutVerificationOnFile()
                .withEvidence("Mandate", Evidence.Source.ByParticipant, Evidence.Status.Expired)
                .in(Status.InProgress).id;

        assertThatThrownBy(() -> transitions.submit(requestId, owner))
                .isInstanceOfSatisfying(EnrichmentIncompleteException.class, e -> assertThat(e.violations())
                        .extracting("field").containsExactly("verification.on-file"));

        assertThat(reload(requestId).status()).isEqualTo(Status.InProgress);
    }

    /// An Expired eHerkenning evidence is no verification: a submit whose only eHerkenning has lapsed is refused
    /// by name.
    @Test
    void submit_nlRequestWhoseOnlyEherkenningIsExpired_refusedByNameAndStaysPut() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = fixtures.aRequest().ownedBy(owner.sub()).withoutVerificationOnFile()
                .withEvidence("EHerkenning", Evidence.Source.Automatic, Evidence.Status.Expired)
                .in(Status.InProgress).id;

        assertThatThrownBy(() -> transitions.submit(requestId, owner))
                .isInstanceOfSatisfying(EnrichmentIncompleteException.class, e -> assertThat(e.violations())
                        .extracting("field").containsExactly("verification.on-file"));

        assertThat(reload(requestId).status()).isEqualTo(Status.InProgress);
    }

    @Test
    void resubmit_nlSentBackRequestWithoutVerificationOnFile_refusedByNameAndStaysSentBack() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = fixtures.aRequest().ownedBy(owner.sub()).withoutVerificationOnFile().in(Status.SentBack).id;

        assertThatThrownBy(() -> transitions.resubmit(requestId, owner))
                .isInstanceOfSatisfying(EnrichmentIncompleteException.class, e -> assertThat(e.violations())
                        .extracting("field").containsExactly("verification.on-file"));

        assertThat(reload(requestId).status()).isEqualTo(Status.SentBack);
    }

    @Test
    void resubmit_nlSentBackRequestWithMandateOnFile_succeeds() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seedOwned(Status.SentBack, owner.sub());

        transitions.resubmit(requestId, owner);

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// Seeds a request whose eHerkenning evidence was matched and then, in a later transaction, mismatched, with no
    /// mandate on file.
    private UUID seedMatchedThenMismatchedEherkenning(UUID owner, Status status) {
        var requestId = fixtures.aRequest().ownedBy(owner).withoutVerificationOnFile()
                .withEvidence("EHerkenning", Evidence.Source.Automatic, Evidence.Status.Approved)
                .in(status).id;
        recordLaterEherkenning(requestId, Evidence.Status.Rejected);
        return requestId;
    }

    /// Records an eHerkenning evidence in its own transaction, so its creation time follows the seeded evidence.
    private void recordLaterEherkenning(UUID requestId, Evidence.Status validationStatus) {
        fixtures.withRequestDo(requestId, request -> {
            var later = new Evidence();
            later.type = "EHerkenning";
            later.source = Evidence.Source.Automatic;
            later.validationStatus = validationStatus;
            request.legalEntityIdentifiersViaJoin().iterator().next().addEvidence(later,
                    Set.of(AttestationType.SIGNATORY));
        });
    }

    private UUID seedAwaiting(UUID owner) {
        return fixtures.aRequest().ownedBy(owner).awaitingHolderConfirmation().in(Status.Created).id;
    }

    /// Seeding goes through [OnboardingFixtures] (COMP-373): its defaults carry an address and a fresh verified
    /// identifier, so the resolved NL evaluator raises no approval-blocking check and `approve` is exercised on the
    /// transition logic alone.
    private UUID seedOwned(Status target, UUID applicantUserId) {
        return fixtures.aRequest().ownedBy(applicantUserId).in(target).id;
    }

    private OnboardingRequest reload(UUID requestId) {
        return fixtures.reload(requestId);
    }

    private UUID seed(Status target) {
        return fixtures.aRequest().in(target).id;
    }
}
