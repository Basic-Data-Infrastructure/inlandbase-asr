package org.bdinetwork.asr.onboarding;

import java.util.List;

import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalStateException;

/// The grouping seam TDR-CORE-0016 introduces: an [OnboardingEvaluator] pairs each admin-facing
/// [BooleanAttributeId] with the [OnboardingRequirement] list that backs it, and the same requirement may back more than
/// one decision. These tests pin the many-to-many claim and the order guarantees the admin panel renders from.
class AttributeRequirementTest {

    @Test
    void decision_derivesItsLabelKeyFromItsId() {
        var decision = new BooleanAttributeId("valid-registered-company", "Valid, registered company");

        assertThat(decision.labelKey()).isEqualTo("onboarding.evaluation.decision.valid-registered-company");
        assertThat(decision.defaultLabel()).isEqualTo("Valid, registered company");
    }

    @Test
    void requirements_admitTheSameRequirementUnderTwoDecisions() {
        var shared = new OnboardingRequirement(fixed("registry.identifier", CheckOutcome.SATISFIED), Severity.BLOCKS,
                Severity.BLOCKS_TECHNICAL);
        var validCompany = new AttributeRequirement(new BooleanAttributeId("valid-registered-company", "Valid company"),
                List.of(shared));
        var secondDecision = new AttributeRequirement(new BooleanAttributeId("second-decision", "Second decision"),
                List.of(shared));

        assertThat(validCompany.requirements()).containsExactly(shared);
        assertThat(secondDecision.requirements()).containsExactly(shared);
    }

    @Test
    void requirements_admitADecisionWithNoRequirementAtAll() {
        var attributeRequirement = new AttributeRequirement(
                new BooleanAttributeId("identity-of-contact", "Identity of contact"), List.of());

        assertThat(attributeRequirement.requirements()).isEmpty();
    }

    @Test
    void evaluate_keepsGroupOrderAndRequirementOrder() {
        var first = new OnboardingRequirement(fixed("first", CheckOutcome.SATISFIED), Severity.ADVISORY,
                Severity.ADVISORY);
        var second = new OnboardingRequirement(fixed("second", CheckOutcome.SATISFIED), Severity.ADVISORY,
                Severity.ADVISORY);
        var third = new OnboardingRequirement(fixed("third", CheckOutcome.SATISFIED), Severity.ADVISORY,
                Severity.ADVISORY);
        var groups = List.of(new AttributeRequirement(new BooleanAttributeId("one", "One"), List.of(first, second)),
                new AttributeRequirement(new BooleanAttributeId("two", "Two"), List.of(third)));

        var evaluation = Evaluation.evaluate(CheckView.of(new OnboardingRequest()), groups);

        assertThat(evaluation.checks()).extracting(CheckResult::checkId).containsExactly("first", "second", "third");
        assertThat(evaluation.attributeRequirements())
                .extracting(attributeRequirement -> attributeRequirement.decision().id())
                .containsExactly("one", "two");
    }

    @Test
    void evaluate_evaluatesASharedRequirementOnce() {
        var shared = new OnboardingRequirement(fixed("shared", CheckOutcome.MISSING), Severity.ADVISORY,
                Severity.BLOCKS);
        var groups = List.of(new AttributeRequirement(new BooleanAttributeId("one", "One"), List.of(shared)),
                new AttributeRequirement(new BooleanAttributeId("two", "Two"), List.of(shared)));

        var evaluation = Evaluation.evaluate(CheckView.of(new OnboardingRequest()), groups);

        assertThat(evaluation.checks()).extracting(CheckResult::checkId).containsExactly("shared");
    }

    /// The one gap the many-to-many model does not close by construction: nothing stops an evaluator from listing the
    /// same check under two decisions as two different requirements (two distinct [OnboardingRequirement] values, so
    /// [Evaluation#evaluate]'s `distinct()` does not collapse them) — COMP-691's residual correctness concern, still
    /// live after the two-axis split (ADR-00024, COMP-923): a check backing two gates now states both severities on the
    /// *one* requirement, so a second list entry for the same checkId is always a composition error, never a legitimate
    /// carve-out. Rejected up front rather than left to silently duplicate the checkId in [Evaluation#checks] or
    /// mis-attribute severity to whichever decision's [Evaluation#checksOf] happens to see first.
    @Test
    void evaluate_sameCheckComposedTwiceAcrossDecisions_throws() {
        var check = fixed("shared", CheckOutcome.MISSING);
        var groups = List.of(
                new AttributeRequirement(new BooleanAttributeId("one", "One"),
                        List.of(new OnboardingRequirement(check, Severity.ADVISORY, Severity.ADVISORY))),
                new AttributeRequirement(new BooleanAttributeId("two", "Two"),
                        List.of(new OnboardingRequirement(check, Severity.BLOCKS, Severity.BLOCKS))));

        assertThatIllegalStateException()
                .isThrownBy(() -> Evaluation.evaluate(CheckView.of(new OnboardingRequest()), groups))
                .withMessageContaining("shared");
    }

    /// A checkId backing two gates states both severities on the one requirement, so listing it once under one decision
    /// group is all a country ever needs — no second entry, and no exception.
    @Test
    void evaluate_oneRequirementStatingBothSeverities_yieldsOneCheckWithBothObserved() {
        var check = fixed("shared", CheckOutcome.MISSING);
        var groups = List.of(new AttributeRequirement(new BooleanAttributeId("one", "One"),
                List.of(new OnboardingRequirement(check, Severity.BLOCKS, Severity.BLOCKS))));

        var evaluation = Evaluation.evaluate(CheckView.of(new OnboardingRequest()), groups);

        assertThat(evaluation.checks()).extracting(CheckResult::checkId).containsExactly("shared");
        assertThat(evaluation.checks()).extracting(CheckResult::submitObs).containsExactly(Severity.BLOCKS);
        assertThat(evaluation.checks()).extracting(CheckResult::acceptObs).containsExactly(Severity.BLOCKS);
    }

    /// A check that ignores the request and reports a fixed outcome.
    private static OnboardingCheck fixed(String checkId, CheckOutcome outcome) {
        return new OnboardingCheck() {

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
        };
    }
}
