package org.bdinetwork.asr.onboarding;

import java.util.List;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The submit gate on an [Evaluation] (ADR-00024): resubmit/Invitation are blocked exactly when a check's `submitObs`
/// is at least [Severity#BLOCKS] and it is not good. A check is "good" when its outcome is `SATISFIED` or
/// `NOT_APPLICABLE`; every other outcome (`MISSING`, `FAILED`, `PENDING`, `AWAITING_JUDGEMENT`) is blocking. `submitObs
/// = ADVISORY` never blocks submit.
class EvaluationTest {

    private static CheckResult check(CheckOutcome outcome, Severity submitObs, Severity acceptObs) {
        return new CheckResult("some.check", outcome, submitObs, acceptObs, "key", "message");
    }

    @Test
    void blocksSubmit_missingCheckAtBlocksSubmit_isTrue() {
        var evaluation = new Evaluation(List.of(check(CheckOutcome.MISSING, Severity.BLOCKS, Severity.ADVISORY)));

        assertThat(evaluation.blocksSubmit()).isTrue();
    }

    @Test
    void blocksSubmit_satisfiedCheckAtBlocksSubmit_isFalse() {
        var evaluation = new Evaluation(List.of(check(CheckOutcome.SATISFIED, Severity.BLOCKS, Severity.ADVISORY)));

        assertThat(evaluation.blocksSubmit()).isFalse();
    }

    @Test
    void blocksSubmit_notApplicableAtBlocksSubmit_isFalse() {
        var evaluation = new Evaluation(
                List.of(check(CheckOutcome.NOT_APPLICABLE, Severity.BLOCKS, Severity.ADVISORY)));

        assertThat(evaluation.blocksSubmit()).isFalse();
    }

    @Test
    void blocksSubmit_failingCheckBelowBlocksSubmit_isFalse() {
        var evaluation = new Evaluation(
                List.of(check(CheckOutcome.FAILED, Severity.ADVISORY, Severity.BLOCKS_TECHNICAL)));

        assertThat(evaluation.blocksSubmit()).isFalse();
    }

    @Test
    void blocksApproval_pendingCheckAtBlocksApproval_isTrue() {
        var evaluation = new Evaluation(List.of(check(CheckOutcome.PENDING, Severity.ADVISORY, Severity.BLOCKS)));

        assertThat(evaluation.blocksApproval()).isTrue();
    }

    @Test
    void blocksApproval_allChecksSatisfied_isFalse() {
        var evaluation = new Evaluation(List.of(check(CheckOutcome.SATISFIED, Severity.ADVISORY, Severity.BLOCKS),
                check(CheckOutcome.NOT_APPLICABLE, Severity.ADVISORY, Severity.BLOCKS_TECHNICAL)));

        assertThat(evaluation.blocksApproval()).isFalse();
    }

    @Test
    void blocksApproval_failingCheckAtAdvisoryOnly_isFalse() {
        var evaluation = new Evaluation(List.of(check(CheckOutcome.FAILED, Severity.ADVISORY, Severity.ADVISORY)));

        assertThat(evaluation.blocksApproval()).isFalse();
    }

    @Test
    void blocksApproval_failingCheckAtBlocksTechnical_isTrue() {
        var evaluation = new Evaluation(
                List.of(check(CheckOutcome.FAILED, Severity.ADVISORY, Severity.BLOCKS_TECHNICAL)));

        assertThat(evaluation.blocksApproval()).isTrue();
    }

    @Test
    void blocksApproval_missingCheckAtBlocksSubmit_isTrue() {
        var evaluation = new Evaluation(
                List.of(check(CheckOutcome.MISSING, Severity.BLOCKS, Severity.BLOCKS_TECHNICAL)));

        assertThat(evaluation.blocksApproval()).isTrue();
    }

    @Test
    void submitBlockers_noBlockingCheck_isEmpty() {
        var evaluation = new Evaluation(List.of(check(CheckOutcome.SATISFIED, Severity.BLOCKS, Severity.ADVISORY),
                check(CheckOutcome.FAILED, Severity.ADVISORY, Severity.BLOCKS_TECHNICAL)));

        assertThat(evaluation.submitBlockers()).isEmpty();
    }

    @Test
    void submitBlockers_oneFailingCheckAtBlocksSubmit_containsThatCheck() {
        var failing = check(CheckOutcome.MISSING, Severity.BLOCKS, Severity.ADVISORY);
        var evaluation = new Evaluation(List.of(failing));

        assertThat(evaluation.submitBlockers()).containsExactly(failing);
    }

    @Test
    void submitBlockers_multipleFailingChecksAtBlocksSubmit_keepsEachAsSeparateEntryInRequirementOrder() {
        var first = new CheckResult("first.check", CheckOutcome.MISSING, Severity.BLOCKS, Severity.ADVISORY, "key1",
                "message1");
        var second = new CheckResult("second.check", CheckOutcome.FAILED, Severity.BLOCKS, Severity.ADVISORY, "key2",
                "message2");
        var evaluation = new Evaluation(List.of(first, second));

        assertThat(evaluation.submitBlockers()).containsExactly(first, second);
    }
}
