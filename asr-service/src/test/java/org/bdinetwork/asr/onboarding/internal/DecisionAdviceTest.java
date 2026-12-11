package org.bdinetwork.asr.onboarding.internal;

import java.util.List;

import org.bdinetwork.asr.attribute.AttributeLifecycleAction;
import org.bdinetwork.asr.onboarding.AttributeRequirement;
import org.bdinetwork.asr.onboarding.BooleanAttributeId;
import org.bdinetwork.asr.onboarding.CheckFinding;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.Evaluation;
import org.bdinetwork.asr.onboarding.OnboardingCheck;
import org.bdinetwork.asr.onboarding.OnboardingRequirement;
import org.bdinetwork.asr.onboarding.Severity;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.exceptions.DecisionOverrideBlockedException;
import org.bdinetwork.asr.onboarding.exceptions.OverrideReasonRequiredException;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.bdinetwork.asr.attribute.AttributeLifecycleAction.reject;
import static org.bdinetwork.asr.attribute.AttributeLifecycleAction.verify;

/// Which answers to an acceptance decision are overrides, and which of them the override ceiling refuses: advice ×
/// action × ceiling, without a request or a database.
class DecisionAdviceTest {

    private static final String DECISION = "valid-registered-company";

    @Test
    void aVerifyOfAGreenDecision_agrees_andNeedsNoReason() {
        var evaluation = evaluationOf(requirement("register.active", CheckOutcome.SATISFIED, Severity.BLOCKS));
        var advice = adviceIn(evaluation);

        assertThat(advice.isOverriddenBy(verify)).isFalse();
        assertThat(advice.overriddenCheckIds(verify)).isEmpty();
        assertThatCode(() -> advice.guardAnswer(verify, null, evaluation, Severity.ADVISORY))
                .doesNotThrowAnyException();
    }

    @Test
    void aRejectOfAGreenDecision_isAnOverrideOfNoCheck_andNeedsAReason() {
        var evaluation = evaluationOf(requirement("register.active", CheckOutcome.SATISFIED, Severity.BLOCKS));
        var advice = adviceIn(evaluation);

        assertThat(advice.isOverriddenBy(reject)).isTrue();
        assertThat(advice.overriddenCheckIds(reject)).isEmpty();
        assertThatThrownBy(() -> advice.guardAnswer(reject, " ", evaluation, Severity.BLOCKS))
                .isInstanceOf(OverrideReasonRequiredException.class);
        assertThatCode(() -> advice.guardAnswer(reject, "known shell company", evaluation, Severity.BLOCKS))
                .doesNotThrowAnyException();
    }

    @Test
    void aVerifyOfADecisionAdvisedAgainst_overridesItsNotGoodChecks_andNeedsAReason() {
        var evaluation = evaluationOf(requirement("register.active", CheckOutcome.SATISFIED, Severity.ADVISORY),
                requirement("identifier.euid.verified", CheckOutcome.PENDING, Severity.ADVISORY));
        var advice = adviceIn(evaluation);

        assertThat(advice.isOverriddenBy(verify)).isTrue();
        assertThat(advice.overriddenCheckIds(verify)).containsExactly("identifier.euid.verified");
        assertThatThrownBy(() -> advice.guardAnswer(verify, null, evaluation, Severity.ADVISORY))
                .isInstanceOf(OverrideReasonRequiredException.class);
        assertThatCode(() -> advice.guardAnswer(verify, "checked by hand", evaluation, Severity.ADVISORY))
                .doesNotThrowAnyException();
    }

    @Test
    void aRejectOfADecisionAdvisedAgainst_agrees() {
        var evaluation = evaluationOf(requirement("identifier.euid.verified", CheckOutcome.PENDING, Severity.BLOCKS));
        var advice = adviceIn(evaluation);

        assertThat(advice.isOverriddenBy(reject)).isFalse();
        assertThat(advice.overriddenCheckIds(reject)).isEmpty();
    }

    /// DE's shape: its ceiling stays ADVISORY, so a not-good check at BLOCKS refuses the verify, reason or not.
    @Test
    void aVerifyOverANotGoodCheckAboveTheCeiling_isRefused() {
        var evaluation = evaluationOf(requirement("identifier.euid.verified", CheckOutcome.PENDING, Severity.BLOCKS));
        var advice = adviceIn(evaluation);

        assertThatThrownBy(() -> advice.guardAnswer(verify, "checked by hand", evaluation, Severity.ADVISORY))
                .isInstanceOfSatisfying(DecisionOverrideBlockedException.class,
                        refused -> assertThat(refused.violations()).extracting(error -> error.field())
                                .containsExactly("identifier.euid.verified"));
    }

    /// NL's and BE's shape: a ceiling of BLOCKS admits that same check.
    @Test
    void aVerifyOverANotGoodCheckAtTheCeiling_goesThroughWithAReason() {
        var evaluation = evaluationOf(requirement("identifier.euid.verified", CheckOutcome.PENDING, Severity.BLOCKS));
        var advice = adviceIn(evaluation);

        assertThatCode(() -> advice.guardAnswer(verify, "checked by hand", evaluation, Severity.BLOCKS))
                .doesNotThrowAnyException();
    }

    @Test
    void aVerifyOverANotGoodBlocksTechnicalCheck_isRefusedUnderAnyCeiling() {
        var evaluation = evaluationOf(
                requirement("identifier.present", CheckOutcome.MISSING, Severity.BLOCKS_TECHNICAL));
        var advice = adviceIn(evaluation);

        assertThatThrownBy(() -> advice.guardAnswer(verify, "checked by hand", evaluation, Severity.BLOCKS))
                .isInstanceOf(DecisionOverrideBlockedException.class);
    }

    @Test
    void theCeilingDoesNotBoundAReject() {
        var evaluation = evaluationOf(
                requirement("identifier.present", CheckOutcome.MISSING, Severity.BLOCKS_TECHNICAL));
        var advice = adviceIn(evaluation);

        assertThatCode(() -> advice.guardAnswer(reject, null, evaluation, Severity.ADVISORY))
                .doesNotThrowAnyException();
    }

    @Test
    void aDecisionWithoutABackingCheck_hasNoAdvice_soNoAnswerOverridesIt() {
        var evaluation = Evaluation.evaluate(CheckView.of(new OnboardingRequest()),
                List.of(new AttributeRequirement(new BooleanAttributeId(DECISION, DECISION), List.of())));
        var advice = adviceIn(evaluation);

        assertThat(advice.rollup()).isNull();
        for (var action : AttributeLifecycleAction.values()) {
            assertThat(advice.isOverriddenBy(action)).as(action.name()).isFalse();
        }
    }

    private static DecisionAdvice adviceIn(Evaluation evaluation) {
        return DecisionAdvice.of(evaluation, DECISION).orElseThrow();
    }

    private static Evaluation evaluationOf(OnboardingRequirement... requirements) {
        return Evaluation.evaluate(CheckView.of(new OnboardingRequest()), List.of(
                new AttributeRequirement(new BooleanAttributeId(DECISION, DECISION), List.of(requirements))));
    }

    private static OnboardingRequirement requirement(String checkId, CheckOutcome outcome, Severity acceptObs) {
        return new OnboardingRequirement(fixed(checkId, outcome), Severity.ADVISORY, acceptObs);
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
