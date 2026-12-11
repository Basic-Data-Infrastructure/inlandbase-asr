package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Set;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The override-aware approval judgement on an [Evaluation] (ADR-00024, two-axis Severity): [#blockingCheckIds] is
/// every not-good check (the set an override may legitimately target, at any `acceptObs`), while
/// [#blocksApproval(Set, Severity)] ignores a named check only when its `acceptObs` is not
/// [Severity#BLOCKS_TECHNICAL] and is at most the given override ceiling. [Severity#BLOCKS_TECHNICAL] is
/// named-but-never-cleared, so overriding one leaves the approve blocked rather than invalid, regardless of the ceiling.
class EvaluationOverrideTest {

    private static CheckResult check(String checkId, CheckOutcome outcome, Severity acceptObs) {
        return new CheckResult(checkId, outcome, Severity.ADVISORY, acceptObs, "key", "message");
    }

    @Test
    void blockingCheckIds_everyNotGoodCheckAtAnySeverity() {
        var evaluation = new Evaluation(
                List.of(check("pending.approval", CheckOutcome.PENDING, Severity.BLOCKS),
                        check("failed.approval", CheckOutcome.FAILED, Severity.BLOCKS),
                        check("good.approval", CheckOutcome.SATISFIED, Severity.BLOCKS),
                        check("failed.technical", CheckOutcome.FAILED, Severity.BLOCKS_TECHNICAL),
                        check("failed.advisory", CheckOutcome.FAILED, Severity.ADVISORY)));

        assertThat(evaluation.blockingCheckIds()).containsExactlyInAnyOrder("pending.approval", "failed.approval",
                "failed.technical", "failed.advisory");
    }

    @Test
    void blocksApproval_overrideOfPendingApprovalCheck_ceilingAdmitsIt_clearsTheBlock() {
        var evaluation = new Evaluation(List.of(check("pending.approval", CheckOutcome.PENDING, Severity.BLOCKS)));

        assertThat(evaluation.blocksApproval(Set.of("pending.approval"), Severity.BLOCKS)).isFalse();
    }

    @Test
    void blocksApproval_overrideOfPendingApprovalCheck_ceilingBelowIt_stillBlocks() {
        var evaluation = new Evaluation(List.of(check("pending.approval", CheckOutcome.PENDING, Severity.BLOCKS)));

        assertThat(evaluation.blocksApproval(Set.of("pending.approval"), Severity.ADVISORY)).isTrue();
    }

    @Test
    void blocksApproval_overrideOfTechnicalCheck_ceilingAtBlocksTechnical_stillBlocks() {
        var evaluation = new Evaluation(
                List.of(check("failed.technical", CheckOutcome.FAILED, Severity.BLOCKS_TECHNICAL)));

        // Even the highest ceiling in the enum never admits an override of a BLOCKS_TECHNICAL acceptObs.
        assertThat(evaluation.blocksApproval(Set.of("failed.technical"), Severity.BLOCKS_TECHNICAL)).isTrue();
    }

    @Test
    void blocksApproval_oneOfTwoApprovalBlockersOverridden_stillBlocks() {
        var evaluation = new Evaluation(List.of(check("a.approval", CheckOutcome.PENDING, Severity.BLOCKS),
                check("b.approval", CheckOutcome.FAILED, Severity.BLOCKS)));

        assertThat(evaluation.blocksApproval(Set.of("a.approval"), Severity.BLOCKS)).isTrue();
    }

    @Test
    void blocksApproval_bothApprovalBlockersOverridden_clearsTheBlock() {
        var evaluation = new Evaluation(List.of(check("a.approval", CheckOutcome.PENDING, Severity.BLOCKS),
                check("b.approval", CheckOutcome.FAILED, Severity.BLOCKS)));

        assertThat(evaluation.blocksApproval(Set.of("a.approval", "b.approval"), Severity.BLOCKS)).isFalse();
    }

    /// The approve refusal names the checks behind it (COMP-388), so the blockers the gate judged on are readable and
    /// travel out as the 409's `errors[]`.
    @Test
    void approvalBlockers_namesEveryCheckAboveAdvisoryNoOverrideClears() {
        var evaluation = new Evaluation(List.of(check("pending.approval", CheckOutcome.PENDING, Severity.BLOCKS),
                check("overridden.approval", CheckOutcome.PENDING, Severity.BLOCKS),
                check("good.approval", CheckOutcome.SATISFIED, Severity.BLOCKS),
                check("failed.technical", CheckOutcome.FAILED, Severity.BLOCKS_TECHNICAL),
                check("failed.advisory", CheckOutcome.FAILED, Severity.ADVISORY)));

        assertThat(evaluation.approvalBlockers(Set.of("overridden.approval"), Severity.BLOCKS))
                .extracting(CheckResult::checkId).containsExactly("pending.approval", "failed.technical");
    }

    @Test
    void approvalBlockers_nothingAboveAdvisoryBlocks_isEmpty() {
        var evaluation = new Evaluation(List.of(check("failed.advisory", CheckOutcome.FAILED, Severity.ADVISORY),
                check("good.approval", CheckOutcome.SATISFIED, Severity.BLOCKS)));

        assertThat(evaluation.approvalBlockers(Set.of(), Severity.ADVISORY)).isEmpty();
    }

    @Test
    void blocksApproval_emptyOverrides_matchesNoArgGate() {
        var evaluation = new Evaluation(List.of(check("pending.approval", CheckOutcome.PENDING, Severity.BLOCKS)));

        assertThat(evaluation.blocksApproval(Set.of(), Severity.ADVISORY)).isEqualTo(evaluation.blocksApproval());
    }

    /// A `BLOCKS_TECHNICAL` check is never overridable regardless of the country's ceiling — the ceiling has nothing
    /// stricter than `BLOCKS_TECHNICAL` to be set to, and even that admits no override (ADR-00024).
    @Test
    void overridableAtApproval_technicalCheck_isNeverOverridable_evenAtTheHighestCeiling() {
        var technical = check("failed.technical", CheckOutcome.FAILED, Severity.BLOCKS_TECHNICAL);

        assertThat(new Evaluation(List.of(technical)).overridableAtApproval(technical, Severity.BLOCKS_TECHNICAL))
                .isFalse();
    }

    @Test
    void overridableAtApproval_blocksCheck_ceilingAdmitsIt_isOverridable() {
        var pending = check("pending.approval", CheckOutcome.PENDING, Severity.BLOCKS);

        assertThat(new Evaluation(List.of(pending)).overridableAtApproval(pending, Severity.BLOCKS)).isTrue();
    }

    @Test
    void overridableAtApproval_blocksCheck_ceilingBelowIt_isNotOverridable() {
        var pending = check("pending.approval", CheckOutcome.PENDING, Severity.BLOCKS);

        assertThat(new Evaluation(List.of(pending)).overridableAtApproval(pending, Severity.ADVISORY)).isFalse();
    }

    /// Reflects how the country composed the check, not what the check found, so it answers the same for a good check.
    /// A client still offers overrides only for a not-good check — the approve verb refuses one naming an already-good
    /// check ([#blockingCheckIds]).
    @Test
    void overridableAtApproval_goodCheck_answersFromCompositionNotOutcome() {
        var good = check("good.approval", CheckOutcome.SATISFIED, Severity.BLOCKS);

        assertThat(new Evaluation(List.of(good)).overridableAtApproval(good, Severity.BLOCKS)).isTrue();
    }

    /// The wire flag and the gate cannot drift: whatever [#overridableAtApproval] reports for a standing block is
    /// exactly the set of overrides [#approvalBlockers] honours.
    @Test
    void overridableAtApproval_agreesWithWhatApprovalBlockersActuallyClears() {
        var blocks = check("terms.signed", CheckOutcome.MISSING, Severity.BLOCKS);
        var technical = check("failed.technical", CheckOutcome.FAILED, Severity.BLOCKS_TECHNICAL);
        var evaluation = new Evaluation(List.of(blocks, technical));

        assertThat(evaluation.overridableAtApproval(blocks, Severity.BLOCKS)).isTrue();
        assertThat(evaluation.approvalBlockers(Set.of("terms.signed"), Severity.BLOCKS))
                .extracting(CheckResult::checkId).containsExactly("failed.technical");

        assertThat(evaluation.overridableAtApproval(technical, Severity.BLOCKS)).isFalse();
        assertThat(evaluation.approvalBlockers(Set.of("terms.signed", "failed.technical"), Severity.BLOCKS))
                .extracting(CheckResult::checkId).containsExactly("failed.technical");
    }
}
