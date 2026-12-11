package org.bdinetwork.asr.onboarding;

import java.util.List;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The enrichment-run delta on two Evaluations (ADR-00024 Phase 3): bracketing a run with
/// getAttributeRequirements-before/getAttributeRequirements-after and diffing on the stable
/// [CheckResult#checkId], [EvaluationDelta#between] reports exactly the checks whose [CheckOutcome] changed — each as an
/// [OutcomeChange] carrying the id and its before/after outcome. Checks whose outcome is unchanged are excluded; nothing
/// is persisted.
class EvaluationDeltaTest {

    private static CheckResult check(String checkId, CheckOutcome outcome) {
        return new CheckResult(checkId, outcome, Severity.ADVISORY, Severity.BLOCKS, "key", "message");
    }

    @Test
    void between_oneOutcomeChanged_reportsThatCheckWithBeforeAndAfter() {
        var before = new Evaluation(List.of(check("identifier.verified", CheckOutcome.PENDING)));
        var after = new Evaluation(List.of(check("identifier.verified", CheckOutcome.SATISFIED)));

        var delta = EvaluationDelta.between(before, after);

        assertThat(delta.changes()).containsExactly(
                new OutcomeChange("identifier.verified", CheckOutcome.PENDING, CheckOutcome.SATISFIED));
    }

    @Test
    void between_multipleOutcomesChanged_reportsAllKeyedByCheckId() {
        var before = new Evaluation(List.of(check("identifier.verified", CheckOutcome.PENDING),
                check("terms.signed", CheckOutcome.MISSING)));
        var after = new Evaluation(List.of(check("identifier.verified", CheckOutcome.SATISFIED),
                check("terms.signed", CheckOutcome.SATISFIED)));

        var delta = EvaluationDelta.between(before, after);

        assertThat(delta.changes()).containsExactlyInAnyOrder(
                new OutcomeChange("identifier.verified", CheckOutcome.PENDING, CheckOutcome.SATISFIED),
                new OutcomeChange("terms.signed", CheckOutcome.MISSING, CheckOutcome.SATISFIED));
    }

    @Test
    void between_identicalEvaluations_yieldsEmptyDelta() {
        var evaluation = new Evaluation(List.of(check("identifier.verified", CheckOutcome.SATISFIED),
                check("terms.signed", CheckOutcome.MISSING)));

        var delta = EvaluationDelta.between(evaluation, evaluation);

        assertThat(delta.changes()).isEmpty();
        assertThat(delta.isEmpty()).isTrue();
    }

    @Test
    void between_someChecksUnchanged_excludesUnchangedFromDelta() {
        var before = new Evaluation(List.of(check("identifier.present", CheckOutcome.SATISFIED),
                check("identifier.verified", CheckOutcome.PENDING)));
        var after = new Evaluation(List.of(check("identifier.present", CheckOutcome.SATISFIED),
                check("identifier.verified", CheckOutcome.SATISFIED)));

        var delta = EvaluationDelta.between(before, after);

        assertThat(delta.changes()).containsExactly(
                new OutcomeChange("identifier.verified", CheckOutcome.PENDING, CheckOutcome.SATISFIED));
    }
}
