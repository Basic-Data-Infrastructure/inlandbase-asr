package org.bdinetwork.asr.onboarding.internal;

import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins the COMP-410 transition topology: the legal `(from, verb) -> to` edges, representative illegal edges, and the
/// open/terminal partition derived from "a state with no outgoing edge". Pure unit test — no Quarkus, no database
/// (mirrors SchemeMintTest / IdentifierUriTest).
class OnboardingLifecycleTest {

    @Test
    void transition_activate_movesCreatedToInProgress() {
        assertThat(OnboardingLifecycle.transition(Status.Created, OnboardingLifecycleAction.activate))
                .contains(Status.InProgress);
    }

    @Test
    void transition_submit_movesCreatedToNeedsReview() {
        assertThat(OnboardingLifecycle.transition(Status.Created, OnboardingLifecycleAction.submit))
                .contains(Status.NeedsReview);
    }

    @Test
    void transition_submit_movesInProgressToNeedsReview() {
        assertThat(OnboardingLifecycle.transition(Status.InProgress, OnboardingLifecycleAction.submit))
                .contains(Status.NeedsReview);
    }

    @Test
    void transition_expireFromCreated_movesToDeclined() {
        assertThat(OnboardingLifecycle.transition(Status.Created, OnboardingLifecycleAction.expire))
                .contains(Status.Declined);
    }

    @Test
    void transition_sendBack_movesNeedsReviewToSentBack() {
        assertThat(OnboardingLifecycle.transition(Status.NeedsReview, OnboardingLifecycleAction.sendBack))
                .contains(Status.SentBack);
    }

    @Test
    void transition_resubmit_movesSentBackToNeedsReview() {
        assertThat(OnboardingLifecycle.transition(Status.SentBack, OnboardingLifecycleAction.resubmit))
                .contains(Status.NeedsReview);
    }

    @Test
    void transition_approve_movesNeedsReviewToApproved() {
        assertThat(OnboardingLifecycle.transition(Status.NeedsReview, OnboardingLifecycleAction.approve))
                .contains(Status.Approved);
    }

    @Test
    void transition_reject_movesNeedsReviewToDeclined() {
        assertThat(OnboardingLifecycle.transition(Status.NeedsReview, OnboardingLifecycleAction.reject))
                .contains(Status.Declined);
    }

    @Test
    void transition_expireFromNeedsReview_isAbsent() {
        assertThat(OnboardingLifecycle.transition(Status.NeedsReview, OnboardingLifecycleAction.expire)).isEmpty();
    }

    @Test
    void transition_expireFromSentBack_movesToDeclined() {
        assertThat(OnboardingLifecycle.transition(Status.SentBack, OnboardingLifecycleAction.expire))
                .contains(Status.Declined);
    }

    /// A rival request loses to the admission that took its identifier, from whichever open state it sits in. `expire`
    /// stays the abandonment sweep; supersession is its own verb so the two reasons never share an audit trail.
    @ParameterizedTest
    @CsvSource({ "Created", "InProgress", "SentBack", "NeedsReview" })
    void transition_supersedeFromAnyOpenState_movesToDeclined(Status from) {
        assertThat(OnboardingLifecycle.transition(from, OnboardingLifecycleAction.supersede))
                .contains(Status.Declined);
    }

    /// A sent-back request answers the admin either way: `resubmit` is the "I'm done, look again" verb, and `submit`
    /// reaches the same review state so the wizard's own Submit works on a returned request too.
    @ParameterizedTest
    @CsvSource({ "resubmit", "submit" })
    void transition_eitherReturnVerbFromSentBack_movesToNeedsReview(OnboardingLifecycleAction verb) {
        assertThat(OnboardingLifecycle.transition(Status.SentBack, verb)).contains(Status.NeedsReview);
    }

    /// The applicant may withdraw from every open state, including `NeedsReview` where the admin's notification
    /// actually matters (COMP-411).
    @ParameterizedTest
    @CsvSource({ "Created", "InProgress", "SentBack", "NeedsReview" })
    void transition_cancelFromAnyOpenState_movesToCancelled(Status from) {
        assertThat(OnboardingLifecycle.transition(from, OnboardingLifecycleAction.cancel)).contains(Status.Cancelled);
    }

    /// A request already decided cannot be withdrawn after the fact: `cancel` out of either terminal state, or out of
    /// `Cancelled` itself, is not a legal edge.
    @ParameterizedTest
    @CsvSource({ "Approved", "Declined", "Cancelled", "Archived" })
    void transition_cancelFromTerminalState_isAbsent(Status from) {
        assertThat(OnboardingLifecycle.transition(from, OnboardingLifecycleAction.cancel)).isEmpty();
    }

    /// COMP-572, broadened per COMP-684 review feedback: the admin's soft reject is legal from every open state, not
    /// just `NeedsReview` — a different outcome the applicant may re-apply after.
    @ParameterizedTest
    @CsvSource({ "Created", "InProgress", "SentBack", "NeedsReview" })
    void transition_archive_movesAnyOpenStateToArchived(Status from) {
        assertThat(OnboardingLifecycle.transition(from, OnboardingLifecycleAction.archive)).contains(Status.Archived);
    }

    /// A terminal state has nothing left to decide: once a request is `Approved`, `Declined`, `Cancelled` or already
    /// `Archived`, `archive` is no longer offered.
    @ParameterizedTest
    @CsvSource({ "Approved", "Declined", "Cancelled", "Archived" })
    void transition_archiveFromAnyTerminalState_isAbsent(Status from) {
        assertThat(OnboardingLifecycle.transition(from, OnboardingLifecycleAction.archive)).isEmpty();
    }

    /// `Cancelled` carries no outgoing edge at all, so it is terminal for free and needs no `supersede` edge — the rule
    /// that every new *open* state needs one does not apply to a terminal one.
    @ParameterizedTest
    @CsvSource({ "activate", "submit", "sendBack", "resubmit", "approve", "reject", "expire", "supersede", "cancel",
            "archive" })
    void transition_anyVerbFromCancelled_isAbsent(OnboardingLifecycleAction verb) {
        assertThat(OnboardingLifecycle.transition(Status.Cancelled, verb)).isEmpty();
    }

    /// COMP-572's "no way back out" criterion, asserted exhaustively rather than by naming the verbs one at a time: no
    /// verb the vocabulary has — nor any verb a later ticket adds — may leave `Archived`.
    @Test
    void transition_everyVerbFromArchived_isAbsent() {
        for (OnboardingLifecycleAction verb : OnboardingLifecycleAction.values()) {
            assertThat(OnboardingLifecycle.transition(Status.Archived, verb))
                    .as("verb %s must not leave the Archived end-state", verb)
                    .isEmpty();
        }
    }

    /// A table-wide regression guard: the topology carries exactly 23 edges (the 19 as-built plus COMP-572's four
    /// `archive` edges, one per open state), so a silent addition or removal elsewhere fails loudly here.
    @Test
    void edges_totalCount_isTwentyThree() {
        long legalEdgeCount = 0;
        for (Status from : Status.values()) {
            for (OnboardingLifecycleAction verb : OnboardingLifecycleAction.values()) {
                if (OnboardingLifecycle.transition(from, verb).isPresent()) {
                    legalEdgeCount++;
                }
            }
        }
        assertThat(legalEdgeCount).isEqualTo(23);
    }

    /// The signatory-verification detour is Milestone 2's, so no state offers a verb reaching for it and the vocabulary
    /// carries no name for where it would land. Pins that the state and its edges arrive together.
    @Test
    void lifecycle_hasNoSignatoryVerificationDetourYet() {
        assertThat(OnboardingLifecycleAction.values()).extracting(Enum::name).doesNotContain("requestVerification",
                "verified");
        assertThat(Status.values()).extracting(Enum::name).doesNotContain("WAITING");
    }

    /// Representative moves absent from the table: a skip (Created straight to approve), every verb out of either
    /// terminal state, a verb applied to the wrong open state, and — the COMP-410 pre-review guarantee — no review
    /// decision out of Created/InProgress and `submit` from any state past NeedsReview.
    @ParameterizedTest
    @CsvSource({ "Created, approve", "Created, reject", "Created, sendBack", "Created, resubmit",
            "InProgress, approve", "InProgress, reject", "InProgress, sendBack", "InProgress, resubmit",
            "NeedsReview, submit", "NeedsReview, activate", "SentBack, activate",
            "Approved, submit", "Declined, submit", "SentBack, approve",
            "SentBack, reject", "SentBack, sendBack", "Approved, approve", "Approved, reject", "Approved, expire",
            "Declined, resubmit", "Declined, expire", "Approved, supersede", "Declined, supersede", })
    void transition_edgeAbsentFromTable_signalsNoSuchEdge(Status from, OnboardingLifecycleAction verb) {
        assertThat(OnboardingLifecycle.transition(from, verb)).isEmpty();
    }

    @ParameterizedTest
    @CsvSource({ "Created, false", "InProgress, false", "SentBack, false", "NeedsReview, false",
            "Approved, true", "Declined, true", "Cancelled, true", "Archived, true", })
    void isTerminal_exhaustiveOverEveryState_matchesTheFourClosedStates(Status status, boolean terminal) {
        assertThat(OnboardingLifecycle.isTerminal(status)).isEqualTo(terminal);
    }

    @ParameterizedTest
    @CsvSource({ "Created, true", "InProgress, true", "SentBack, true", "NeedsReview, true",
            "Approved, false", "Declined, false", "Cancelled, false", "Archived, false", })
    void isOpen_exhaustiveOverEveryState_isExactNegationOfTerminal(Status status, boolean open) {
        assertThat(OnboardingLifecycle.isOpen(status)).isEqualTo(open);
        assertThat(OnboardingLifecycle.isOpen(status)).isNotEqualTo(OnboardingLifecycle.isTerminal(status));
    }

    /// The shell's `cancel` guard reads its legal from-states here rather than restating them, so a later edit to the
    /// `cancel` edges cannot leave the two disagreeing.
    @Test
    void statesAllowing_cancel_isExactlyTheFourOpenStates() {
        assertThat(OnboardingLifecycle.statesAllowing(OnboardingLifecycleAction.cancel)).containsExactlyInAnyOrder(
                Status.Created, Status.InProgress, Status.SentBack, Status.NeedsReview);
    }

    /// A verb no state offers yields the empty set rather than every state, so a guard reading it refuses everything
    /// instead of admitting everything.
    @Test
    void statesAllowing_verbWithNoEdgeOutOfATerminalState_excludesThatState() {
        assertThat(OnboardingLifecycle.statesAllowing(OnboardingLifecycleAction.approve))
                .containsExactly(Status.NeedsReview);
    }

    @Test
    void openStates_isExactlyTheFourInProgressStates() {
        assertThat(OnboardingLifecycle.openStates()).containsExactlyInAnyOrder(Status.Created, Status.InProgress,
                Status.SentBack, Status.NeedsReview);
    }

    /// COMP-572 replaced COMP-412's `archivableStates()` — the marker's "every terminal status" set — with topology
    /// edges, so the shell's archive guard reads the same `statesAllowing` every other verb's guard reads. COMP-684
    /// review feedback then broadened the edge set from `NeedsReview` alone to every open state.
    @Test
    void statesAllowing_archive_isExactlyTheOpenStates() {
        assertThat(OnboardingLifecycle.statesAllowing(OnboardingLifecycleAction.archive))
                .containsExactlyInAnyOrder(Status.Created, Status.InProgress, Status.SentBack, Status.NeedsReview);
    }

    /// The two hard review closings share `NeedsReview` as their only from-state, so a reader comparing them reads one
    /// table. Unlike them, `archive` (COMP-684) is legal from every open state, not just `NeedsReview`.
    @Test
    void statesAllowing_theTwoReviewDecisionVerbs_shareNeedsReviewAsTheirOnlyFromState() {
        assertThat(OnboardingLifecycle.statesAllowing(OnboardingLifecycleAction.reject))
                .containsExactly(Status.NeedsReview);
        assertThat(OnboardingLifecycle.statesAllowing(OnboardingLifecycleAction.approve))
                .containsExactly(Status.NeedsReview);
    }

    /// COMP-413: unlike a review decision, flag carries no state restriction — every status, open or closed, is
    /// flaggable, `Archived` included.
    @ParameterizedTest
    @CsvSource({ "Created", "InProgress", "SentBack", "NeedsReview", "Approved", "Declined", "Cancelled", "Archived" })
    void isFlaggable_exhaustiveOverEveryState_alwaysTrue(Status status) {
        assertThat(OnboardingLifecycle.isFlaggable(status)).isTrue();
    }
}
