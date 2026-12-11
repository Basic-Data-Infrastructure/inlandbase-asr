package org.bdinetwork.asr.onboarding;

import java.util.List;

/// Lookups into an [Evaluation] that every country evaluator's test needs: find a decision group, list its evidence,
/// find one check result.
///
/// @apiNote Each lookup fails the test with a named assertion error rather than returning an absent value: a test asking
///          for a decision or check the evaluator never composed has a wrong expectation, not an empty result.
public final class EvaluationFixtures {

    private EvaluationFixtures() {
    }

    /// Returns the decision group with the given id.
    public static AttributeRequirement decision(Evaluation evaluation, String decisionId) {
        return evaluation.attributeRequirements().stream()
                .filter(attributeRequirement -> attributeRequirement.decision().id().equals(decisionId)).findFirst()
                .orElseThrow(() -> new AssertionError(
                        "No decision with id " + decisionId + " in " + evaluation.attributeRequirements()));
    }

    /// Returns the check ids listed as evidence for one decision, in the evaluator's declaration order. Empty for a
    /// decision the evaluator declared with no evidence at all.
    public static List<String> evidenceFor(Evaluation evaluation, String decisionId) {
        return decision(evaluation, decisionId).requirements().stream()
                .map(requirement -> requirement.check().checkId()).toList();
    }

    /// Returns the result of the check with the given id.
    public static CheckResult check(Evaluation evaluation, String checkId) {
        return evaluation.checks().stream().filter(result -> result.checkId().equals(checkId)).findFirst()
                .orElseThrow(() -> new AssertionError("No check with id " + checkId + " in " + evaluation.checks()));
    }
}
