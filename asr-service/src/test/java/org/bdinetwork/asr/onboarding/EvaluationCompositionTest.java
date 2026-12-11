package org.bdinetwork.asr.onboarding;

import java.util.List;

import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The composition seam (ADR-00024): [Evaluation#evaluate] maps ordered [OnboardingRequirement] triples into an
/// [Evaluation], applying each requirement's two country-assigned [Severity] observations to the outcome its
/// [OnboardingCheck] computes. Severity lives in the requirement, never in the check — the same check yields different
/// [CheckResult] severities under different onboarding requirements.
class EvaluationCompositionTest {

    @Test
    void of_appliesRequirementSeverityToCheckOutcome() {
        var requirements = List.of(new OnboardingRequirement(fixed("some.check", CheckOutcome.MISSING),
                Severity.ADVISORY, Severity.BLOCKS));

        var result = evaluate(new OnboardingRequest(), requirements).checks().getFirst();

        assertThat(result.checkId()).isEqualTo("some.check");
        assertThat(result.outcome()).isEqualTo(CheckOutcome.MISSING);
        assertThat(result.submitObs()).isEqualTo(Severity.ADVISORY);
        assertThat(result.acceptObs()).isEqualTo(Severity.BLOCKS);
        assertThat(result.messageKey()).isEqualTo("onboarding.evaluation.some.check");
        assertThat(result.defaultMessage()).isEqualTo("some.check message");
    }

    @Test
    void of_sameCheckDifferentSeverities_yieldsDifferentResultSeverity() {
        var check = fixed("shared", CheckOutcome.PENDING);

        var advisory = evaluate(new OnboardingRequest(),
                List.of(new OnboardingRequirement(check, Severity.ADVISORY, Severity.ADVISORY)));
        var blocking = evaluate(new OnboardingRequest(),
                List.of(new OnboardingRequirement(check, Severity.BLOCKS, Severity.BLOCKS_TECHNICAL)));

        assertThat(advisory.checks().getFirst().acceptObs()).isEqualTo(Severity.ADVISORY);
        assertThat(blocking.checks().getFirst().submitObs()).isEqualTo(Severity.BLOCKS);
        assertThat(blocking.checks().getFirst().acceptObs()).isEqualTo(Severity.BLOCKS_TECHNICAL);
    }

    @Test
    void of_preservesRequirementsOrder() {
        var requirements = List.of(
                new OnboardingRequirement(fixed("first", CheckOutcome.SATISFIED), Severity.ADVISORY, Severity.ADVISORY),
                new OnboardingRequirement(fixed("second", CheckOutcome.SATISFIED), Severity.ADVISORY,
                        Severity.ADVISORY));

        var evaluation = evaluate(new OnboardingRequest(), requirements);

        assertThat(evaluation.checks()).extracting(CheckResult::checkId).containsExactly("first", "second");
    }

    /// Builds an Evaluation with no declared decisions, for a test that cares only about severity — the canonical
    /// constructor [Evaluation] takes checks directly, so this is what [Evaluation#evaluate] does minus the decisions.
    private static Evaluation evaluate(OnboardingRequest request, List<OnboardingRequirement> requirements) {
        return new Evaluation(requirements.stream().map(entry -> entry.evaluate(CheckView.of(request))).toList());
    }

    /// A check that ignores the request and reports a fixed outcome — enough to observe how the requirement's severity
    /// is applied on top of it.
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
