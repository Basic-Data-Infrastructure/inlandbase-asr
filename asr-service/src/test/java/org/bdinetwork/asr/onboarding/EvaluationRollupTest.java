package org.bdinetwork.asr.onboarding;

import java.util.List;

import org.bdinetwork.asr.common.Rollup;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The four-value admin stoplight projection of an [Evaluation] (ADR-00024, COMP-173, COMP-923). Worst-first: a hard
/// block (`submitObs` at [Severity#BLOCKS] or a failing `acceptObs` at [Severity#BLOCKS_TECHNICAL]) is
/// [Rollup#RED]; otherwise a clean approval gate is [Rollup#GREEN]; otherwise the only remaining not-good checks sit at
/// `acceptObs` [Severity#BLOCKS], where [Rollup#ATTENTION] holds **iff** every such check is
/// [CheckOutcome#AWAITING_JUDGEMENT] (the admin herself acts next); any other blocking outcome there —
/// [CheckOutcome#MISSING]/[CheckOutcome#FAILED]/[CheckOutcome#PENDING] — means a machine or the applicant still owes
/// something, so [Rollup#WAITING] wins.
class EvaluationRollupTest {

    private static CheckResult check(CheckOutcome outcome, Severity submitObs, Severity acceptObs) {
        return new CheckResult("some.check", outcome, submitObs, acceptObs, "key", "message");
    }

    @Test
    void rollup_missingAtBlocksSubmit_isRed() {
        var evaluation = new Evaluation(
                List.of(check(CheckOutcome.MISSING, Severity.BLOCKS, Severity.BLOCKS_TECHNICAL)));

        assertThat(evaluation.rollup()).isEqualTo(Rollup.RED);
    }

    @Test
    void rollup_failingAtBlocksTechnical_isRed() {
        var evaluation = new Evaluation(
                List.of(check(CheckOutcome.FAILED, Severity.ADVISORY, Severity.BLOCKS_TECHNICAL)));

        assertThat(evaluation.rollup()).isEqualTo(Rollup.RED);
    }

    @Test
    void rollup_allChecksGood_isGreen() {
        var evaluation = new Evaluation(
                List.of(check(CheckOutcome.SATISFIED, Severity.BLOCKS, Severity.BLOCKS_TECHNICAL),
                        check(CheckOutcome.NOT_APPLICABLE, Severity.ADVISORY, Severity.BLOCKS_TECHNICAL),
                        check(CheckOutcome.SATISFIED, Severity.ADVISORY, Severity.BLOCKS)));

        assertThat(evaluation.rollup()).isEqualTo(Rollup.GREEN);
    }

    @Test
    void rollup_onlyFailingChecksAreAdvisory_isGreen() {
        var evaluation = new Evaluation(List.of(check(CheckOutcome.SATISFIED, Severity.ADVISORY, Severity.BLOCKS),
                check(CheckOutcome.FAILED, Severity.ADVISORY, Severity.ADVISORY)));

        assertThat(evaluation.rollup()).isEqualTo(Rollup.GREEN);
    }

    /// The COMP-173 bug-fix case: an in-flight verification (e.g. NL/DE `identifier.verified`) is a machine's to
    /// resolve, so the admin is *waiting*, not summoned.
    @Test
    void rollup_pendingAtBlocksApproval_isWaiting() {
        var evaluation = new Evaluation(List.of(check(CheckOutcome.PENDING, Severity.ADVISORY, Severity.BLOCKS)));

        assertThat(evaluation.rollup()).isEqualTo(Rollup.WAITING);
    }

    @Test
    void rollup_awaitingJudgementAtBlocksApproval_isAttention() {
        var evaluation = new Evaluation(
                List.of(check(CheckOutcome.AWAITING_JUDGEMENT, Severity.ADVISORY, Severity.BLOCKS)));

        assertThat(evaluation.rollup()).isEqualTo(Rollup.ATTENTION);
    }

    /// An ADVISORY check never gates approval, so its outcome — even a decided negative — cannot demote ATTENTION.
    @Test
    void rollup_awaitingJudgementAtBlocksApprovalWithFailedAdvisory_isAttention() {
        var evaluation = new Evaluation(
                List.of(check(CheckOutcome.AWAITING_JUDGEMENT, Severity.ADVISORY, Severity.BLOCKS),
                        check(CheckOutcome.FAILED, Severity.ADVISORY, Severity.ADVISORY)));

        assertThat(evaluation.rollup()).isEqualTo(Rollup.ATTENTION);
    }

    @Test
    void rollup_missingAtBlocksApproval_isWaiting() {
        var evaluation = new Evaluation(List.of(check(CheckOutcome.MISSING, Severity.ADVISORY, Severity.BLOCKS)));

        assertThat(evaluation.rollup()).isEqualTo(Rollup.WAITING);
    }

    @Test
    void rollup_failingAtBlocksApproval_isWaiting() {
        var evaluation = new Evaluation(List.of(check(CheckOutcome.FAILED, Severity.ADVISORY, Severity.BLOCKS)));

        assertThat(evaluation.rollup()).isEqualTo(Rollup.WAITING);
    }

    /// WAITING-wins: the admin cannot sensibly judge while a machine or the applicant still owes something, so any
    /// non-`AWAITING_JUDGEMENT` blocking outcome at `acceptObs` [Severity#BLOCKS] demotes ATTENTION to WAITING.
    @Test
    void rollup_awaitingJudgementAndFailedAtBlocksApproval_waitingWins() {
        var evaluation = new Evaluation(
                List.of(check(CheckOutcome.AWAITING_JUDGEMENT, Severity.ADVISORY, Severity.BLOCKS),
                        check(CheckOutcome.FAILED, Severity.ADVISORY, Severity.BLOCKS)));

        assertThat(evaluation.rollup()).isEqualTo(Rollup.WAITING);
    }

    @Test
    void rollup_awaitingJudgementAndMissingAtBlocksApproval_waitingWins() {
        var evaluation = new Evaluation(
                List.of(check(CheckOutcome.AWAITING_JUDGEMENT, Severity.ADVISORY, Severity.BLOCKS),
                        check(CheckOutcome.MISSING, Severity.ADVISORY, Severity.BLOCKS)));

        assertThat(evaluation.rollup()).isEqualTo(Rollup.WAITING);
    }

    @Test
    void rollup_awaitingJudgementAndPendingAtBlocksApproval_waitingWins() {
        var evaluation = new Evaluation(
                List.of(check(CheckOutcome.AWAITING_JUDGEMENT, Severity.ADVISORY, Severity.BLOCKS),
                        check(CheckOutcome.PENDING, Severity.ADVISORY, Severity.BLOCKS)));

        assertThat(evaluation.rollup()).isEqualTo(Rollup.WAITING);
    }

    /// A hard block dominates a softer one: a failing `BLOCKS_TECHNICAL` `acceptObs` check makes the row RED even when
    /// a `BLOCKS`-`acceptObs` check is merely PENDING.
    @Test
    void rollup_hardBlockDominatesPendingApproval_isRed() {
        var evaluation = new Evaluation(
                List.of(check(CheckOutcome.FAILED, Severity.ADVISORY, Severity.BLOCKS_TECHNICAL),
                        check(CheckOutcome.PENDING, Severity.ADVISORY, Severity.BLOCKS)));

        assertThat(evaluation.rollup()).isEqualTo(Rollup.RED);
    }

    // The suggested per-decision rollup (TDR-CORE-0016): the same worst-first order, read over one decision's own
    // evidence. It differs from the global rollup in one deliberate way — every not-good check counts towards
    // ATTENTION/WAITING, ADVISORY included — because a decision the admin must answer is unsettled while any of its
    // evidence is unsettled, even where nothing there blocks approval. NL's terms-and-conditions-accepted decision is the live
    // example: two ADVISORY, AWAITING_JUDGEMENT checks, so amber rather than green.

    @Test
    void rollupOf_notGoodAtBlocksSubmitInTheGroup_isRed() {
        var group = attributeRequirement("one",
                requirement("a", CheckOutcome.MISSING, Severity.BLOCKS, Severity.BLOCKS_TECHNICAL));

        assertThat(evaluationOf(group).rollupOf(group)).contains(Rollup.RED);
    }

    @Test
    void rollupOf_failingAtBlocksTechnicalInTheGroup_isRed() {
        var group = attributeRequirement("one",
                requirement("a", CheckOutcome.FAILED, Severity.ADVISORY, Severity.BLOCKS_TECHNICAL));

        assertThat(evaluationOf(group).rollupOf(group)).contains(Rollup.RED);
    }

    @Test
    void rollupOf_everyCheckInTheGroupGood_isGreen() {
        var group = attributeRequirement("one",
                requirement("a", CheckOutcome.SATISFIED, Severity.BLOCKS, Severity.BLOCKS_TECHNICAL),
                requirement("b", CheckOutcome.NOT_APPLICABLE, Severity.ADVISORY, Severity.ADVISORY));

        assertThat(evaluationOf(group).rollupOf(group)).contains(Rollup.GREEN);
    }

    @Test
    void rollupOf_everyNotGoodCheckAwaitsTheAdmin_isAttention() {
        var group = attributeRequirement("one",
                requirement("a", CheckOutcome.AWAITING_JUDGEMENT, Severity.ADVISORY, Severity.ADVISORY),
                requirement("b", CheckOutcome.SATISFIED, Severity.ADVISORY, Severity.ADVISORY));

        assertThat(evaluationOf(group).rollupOf(group)).contains(Rollup.ATTENTION);
    }

    @Test
    void rollupOf_someNotGoodCheckAwaitsAMachine_isWaiting() {
        var group = attributeRequirement("one",
                requirement("a", CheckOutcome.AWAITING_JUDGEMENT, Severity.ADVISORY, Severity.ADVISORY),
                requirement("b", CheckOutcome.PENDING, Severity.ADVISORY, Severity.ADVISORY));

        assertThat(evaluationOf(group).rollupOf(group)).contains(Rollup.WAITING);
    }

    @Test
    void rollupOf_aDecisionWithNoEvidence_suggestsNothing() {
        var group = attributeRequirement("one");

        assertThat(evaluationOf(group).rollupOf(group)).isEmpty();
    }

    /// A group's suggestion reads that group's own checks and nothing else, and computing it never moves the global
    /// rollup — the gate stays exactly [Evaluation#rollup].
    @Test
    void rollupOf_readsItsOwnGroupOnly_andLeavesTheGlobalRollupAlone() {
        var red = attributeRequirement("red",
                requirement("a", CheckOutcome.FAILED, Severity.ADVISORY, Severity.BLOCKS_TECHNICAL));
        var green = attributeRequirement("green",
                requirement("b", CheckOutcome.SATISFIED, Severity.ADVISORY, Severity.ADVISORY));
        var evaluation = evaluationOf(red, green);

        assertThat(evaluation.rollupOf(red)).contains(Rollup.RED);
        assertThat(evaluation.rollupOf(green)).contains(Rollup.GREEN);
        assertThat(evaluation.rollup()).isEqualTo(Rollup.RED);
    }

    /// Evidence is many-to-many, so one requirement listed under two decisions colours both.
    @Test
    void rollupOf_aSharedRequirement_countsUnderBothDecisions() {
        var shared = requirement("shared", CheckOutcome.FAILED, Severity.ADVISORY, Severity.BLOCKS_TECHNICAL);
        var first = new AttributeRequirement(new BooleanAttributeId("first", "First"), List.of(shared));
        var second = new AttributeRequirement(new BooleanAttributeId("second", "Second"), List.of(shared));
        var evaluation = evaluationOf(first, second);

        assertThat(evaluation.rollupOf(first)).contains(Rollup.RED);
        assertThat(evaluation.rollupOf(second)).contains(Rollup.RED);
        assertThat(evaluation.checks()).hasSize(1);
    }

    private static AttributeRequirement attributeRequirement(String decisionId, OnboardingRequirement... requirements) {
        return new AttributeRequirement(new BooleanAttributeId(decisionId, decisionId), List.of(requirements));
    }

    private static Evaluation evaluationOf(AttributeRequirement... groups) {
        return Evaluation.evaluate(CheckView.of(new OnboardingRequest()), List.of(groups));
    }

    private static OnboardingRequirement requirement(
            String checkId,
            CheckOutcome outcome,
            Severity submitObs,
            Severity acceptObs) {
        return new OnboardingRequirement(new OnboardingCheck() {

            @Override
            public String checkId() {
                return checkId;
            }

            @Override
            public CheckFinding evaluate(CheckView request) {
                return CheckFinding.of(outcome);
            }

            @Override
            public String defaultMessage() {
                return checkId + " message";
            }
        }, submitObs, acceptObs);
    }
}
