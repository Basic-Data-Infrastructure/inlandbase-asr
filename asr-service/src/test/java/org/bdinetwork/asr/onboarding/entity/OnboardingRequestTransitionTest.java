package org.bdinetwork.asr.onboarding.entity;

import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.exceptions.IllegalTransitionException;
import org.bdinetwork.asr.onboarding.exceptions.MarkerAlreadyAppliedException;
import org.bdinetwork.asr.onboarding.exceptions.MarkerNotApplicableException;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;

/// Pins the entity status lock (ADR-00012 Phase 1, reshaped by COMP-410): `transitionTo` is the only mutator of
/// `status`, it accepts a legal target and refuses an illegal one loudly. Pure unit test — no JPA bootstrap, the entity
/// is exercised as a POJO.
class OnboardingRequestTransitionTest {

    @Test
    void markCreated_landsInCreated() {
        var request = new OnboardingRequest();

        request.markCreated();

        assertThat(request.status()).isEqualTo(Status.Created);
    }

    @Test
    void transitionTo_legalTarget_advancesStatus() {
        var request = created();

        request.transitionTo(Status.NeedsReview);

        assertThat(request.status()).isEqualTo(Status.NeedsReview);
    }

    /// COMP-410 collapsed the admin's separate claim step into submit, so Created reaches NeedsReview directly — but
    /// the review decisions (approve/reject/sendBack) still refuse a request that has not been submitted.
    @Test
    void transitionTo_approvedFromCreated_throwsAndLeavesStatusUnchanged() {
        var request = created();

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> request.transitionTo(Status.Approved));

        assertThat(request.status()).isEqualTo(Status.Created);
    }

    @Test
    void transitionTo_illegalTarget_throwsAndLeavesStatusUnchanged() {
        var request = submitted();

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> request.transitionTo(Status.InProgress));

        assertThat(request.status()).isEqualTo(Status.NeedsReview);
    }

    @Test
    void transitionTo_outOfTerminalState_throws() {
        var request = submitted();
        request.transitionTo(Status.Declined);

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> request.transitionTo(Status.NeedsReview));
    }

    /// COMP-572: archiving is the admin's soft reject and a real transition, not a marker beside the status.
    @Test
    void transitionTo_archivedFromNeedsReview_advancesStatus() {
        var request = submitted();

        request.transitionTo(Status.Archived);

        assertThat(request.status()).isEqualTo(Status.Archived);
    }

    /// COMP-684 review feedback broadened the soft reject from `NeedsReview` alone to every open state: before the
    /// request reaches review is no longer a refusal.
    @Test
    void transitionTo_archivedFromCreated_advancesStatus() {
        var request = created();

        request.transitionTo(Status.Archived);

        assertThat(request.status()).isEqualTo(Status.Archived);
    }

    @Test
    void transitionTo_archivedFromAwaitingRequest_clearsAwaitingMarker() {
        var request = created();
        request.markAwaitingHolderConfirmation();

        request.transitionTo(Status.Archived);

        assertThat(request.awaitingHolderConfirmation).isFalse();
    }

    @Test
    void transitionTo_archivedFromDeclined_throwsAndLeavesStatusUnchanged() {
        var request = declined();

        assertThatExceptionOfType(IllegalTransitionException.class)
                .isThrownBy(() -> request.transitionTo(Status.Archived));

        assertThat(request.status()).isEqualTo(Status.Declined);
    }

    /// `Archived` is an end-state: COMP-572 removed `unarchive`, so the entity must refuse every attempt to walk the
    /// request back out — including back to the `NeedsReview` it was archived from.
    @Test
    void transitionTo_outOfArchived_throwsForEveryTarget() {
        for (Status target : Status.values()) {
            var request = archived();

            assertThatExceptionOfType(IllegalTransitionException.class)
                    .as("no target may be reachable from the Archived end-state, including %s", target)
                    .isThrownBy(() -> request.transitionTo(target));

            assertThat(request.status()).isEqualTo(Status.Archived);
        }
    }

    @Test
    void deletePermanently_archivedRequest_setsDeleted() {
        var request = archived();

        request.deletePermanently();

        assertThat(request.deleted).isTrue();
    }

    /// A delete stays the second of two confirmed acts, and `Archived` is the only status that counts as the first one:
    /// an `Approved` request admitted a Participant and a `Declined` one is what a later evaluator warning reads.
    @Test
    void deletePermanently_anyStatusButArchived_throwsAndLeavesRequestUndeleted() {
        for (Status status : Status.values()) {
            if (status == Status.Archived) {
                continue;
            }
            var request = at(status);

            assertThatExceptionOfType(MarkerNotApplicableException.class)
                    .as("a request in %s must not be deletable in one step", status)
                    .isThrownBy(request::deletePermanently);

            assertThat(request.deleted).isFalse();
        }
    }

    /// COMP-413: flag is a marker orthogonal to `status`, legal on any status and mandatory-reasoned.
    @Test
    void flag_openRequest_stampsReasonActorAndTimestampAndLeavesStatusUntouched() {
        var request = created();
        var actorSub = java.util.UUID.randomUUID();

        request.flag(actorSub, "Suspicious identifier reuse");

        assertThat(request.isFlagged()).isTrue();
        assertThat(request.flaggedReason).isEqualTo("Suspicious identifier reuse");
        assertThat(request.flaggedBy).isEqualTo(actorSub);
        assertThat(request.flaggedAt).isNotNull();
        assertThat(request.status()).isEqualTo(Status.Created);
    }

    @Test
    void flag_terminalRequest_alsoAllowed() {
        var request = declined();
        var actorSub = java.util.UUID.randomUUID();

        request.flag(actorSub, "Needs a second look");

        assertThat(request.isFlagged()).isTrue();
        assertThat(request.status()).isEqualTo(Status.Declined);
    }

    @Test
    void flag_blankReason_throwsAndSetsNoMarker() {
        var request = created();
        var actorSub = java.util.UUID.randomUUID();

        assertThatExceptionOfType(IllegalArgumentException.class).isThrownBy(() -> request.flag(actorSub, "  "));

        assertThat(request.isFlagged()).isFalse();
    }

    @Test
    @SuppressWarnings("NullAway") // deliberately violates the non-null reason contract to prove the fail-fast
    void flag_nullReason_throws() {
        var request = created();
        var actorSub = java.util.UUID.randomUUID();

        assertThatExceptionOfType(IllegalArgumentException.class).isThrownBy(() -> request.flag(actorSub, null));
    }

    @Test
    void flag_alreadyFlagged_throwsMarkerAlreadyApplied() {
        var request = created();
        var actorSub = java.util.UUID.randomUUID();
        request.flag(actorSub, "First reason");

        assertThatExceptionOfType(MarkerAlreadyAppliedException.class)
                .isThrownBy(() -> request.flag(actorSub, "Second reason"));

        assertThat(request.flaggedReason).isEqualTo("First reason");
    }

    @Test
    void unflag_flaggedRequest_clearsMarkerAndLeavesStatusUntouched() {
        var request = created();
        var actorSub = java.util.UUID.randomUUID();
        request.flag(actorSub, "Some reason");

        request.unflag();

        assertThat(request.isFlagged()).isFalse();
        assertThat(request.flaggedReason).isNull();
        assertThat(request.flaggedBy).isNull();
        assertThat(request.flaggedAt).isNull();
        assertThat(request.status()).isEqualTo(Status.Created);
    }

    @Test
    void unflag_notFlagged_throwsMarkerAlreadyApplied() {
        var request = created();

        assertThatExceptionOfType(MarkerAlreadyAppliedException.class).isThrownBy(request::unflag);
    }

    /// COMP-415: a reminder is only worth sending while the request is live, meaning open. Since COMP-572 `isLive`
    /// reads nothing but the status, so `Archived` refuses a reminder for the same reason `Declined` does.
    @Test
    void sendReminder_openRequest_stampsMarkerAndLeavesStatusUntouched() {
        var request = created();
        var actorSub = java.util.UUID.randomUUID();

        request.sendReminder(actorSub);

        assertThat(request.lastReminderAt).isNotNull();
        assertThat(request.lastReminderBy).isEqualTo(actorSub);
        assertThat(request.status()).isEqualTo(Status.Created);
    }

    @Test
    void sendReminder_terminalRequest_throwsAndSetsNoMarker() {
        var request = declined();
        var actorSub = java.util.UUID.randomUUID();

        assertThatExceptionOfType(MarkerNotApplicableException.class)
                .isThrownBy(() -> request.sendReminder(actorSub));

        assertThat(request.lastReminderAt).isNull();
    }

    @Test
    void sendReminder_archivedRequest_throwsAndSetsNoMarker() {
        var request = archived();
        var actorSub = java.util.UUID.randomUUID();

        assertThatExceptionOfType(MarkerNotApplicableException.class)
                .isThrownBy(() -> request.sendReminder(actorSub));

        assertThat(request.lastReminderAt).isNull();
    }

    private static OnboardingRequest declined() {
        return at(Status.Declined);
    }

    private static OnboardingRequest archived() {
        return at(Status.Archived);
    }

    /// Builds a request sitting in `status`, walking it there through the real transitions so no test starts from a
    /// state the lifecycle cannot actually produce.
    private static OnboardingRequest at(Status status) {
        return switch (status) {
        case Created -> created();
        case InProgress -> {
            var request = created();
            request.activate();
            yield request;
        }
        case NeedsReview -> submitted();
        case SentBack -> {
            var request = submitted();
            request.transitionTo(Status.SentBack);
            yield request;
        }
        case Approved, Declined, Cancelled, Archived -> {
            var request = submitted();
            request.transitionTo(status);
            yield request;
        }
        };
    }

    private static OnboardingRequest created() {
        var request = new OnboardingRequest();
        request.markCreated();
        return request;
    }

    private static OnboardingRequest submitted() {
        var request = created();
        request.transitionTo(Status.NeedsReview);
        return request;
    }
}
