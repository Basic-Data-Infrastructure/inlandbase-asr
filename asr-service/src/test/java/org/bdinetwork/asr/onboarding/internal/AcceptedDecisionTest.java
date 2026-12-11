package org.bdinetwork.asr.onboarding.internal;

import java.util.List;

import org.bdinetwork.asr.common.Rollup;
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
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The classification COMP-681 persists on Accept/Reject: which of the country's declared decisions the admin accepted
/// against a negative suggestion, and which check results were not good under each at that moment.
class AcceptedDecisionTest {

    @Test
    void of_snapshotsOneEntryPerDeclaredDecisionInDeclarationOrder() {
        var evaluation = Evaluation.evaluate(CheckView.of(new OnboardingRequest()),
                List.of(group("valid-registered-company", satisfied("registry.identifier")),
                        group("terms-and-conditions-accepted", satisfied("representative.role"))));

        var accepted = AcceptedDecision.of(evaluation);

        assertThat(accepted).extracting(AcceptedDecision::decisionId).containsExactly("valid-registered-company",
                "terms-and-conditions-accepted");
    }

    @Test
    void of_reportsAGreenSuggestionAsNotOverridden() {
        var evaluation = Evaluation.evaluate(CheckView.of(new OnboardingRequest()),
                List.of(group("valid-registered-company", satisfied("registry.identifier"))));

        var accepted = AcceptedDecision.of(evaluation);

        assertThat(accepted).singleElement()
                .satisfies(entry -> assertThat(entry.suggestedRollup()).isEqualTo(Rollup.GREEN))
                .satisfies(entry -> assertThat(entry.overridden()).isFalse())
                .satisfies(entry -> assertThat(entry.notGoodCheckIds()).isEmpty());
    }

    /// A decision the admin answers against the backend's own negative suggestion is the one the audit trail must name.
    @Test
    void of_reportsANegativeSuggestionAsOverriddenAndNamesItsNotGoodChecks() {
        var evaluation = Evaluation.evaluate(CheckView.of(new OnboardingRequest()),
                List.of(group("terms-and-conditions-accepted",
                        satisfied("representative.role"), awaitingJudgement("representative.signature"))));

        var accepted = AcceptedDecision.of(evaluation);

        assertThat(accepted).singleElement()
                .satisfies(entry -> assertThat(entry.suggestedRollup()).isEqualTo(Rollup.ATTENTION))
                .satisfies(entry -> assertThat(entry.overridden()).isTrue())
                .satisfies(entry -> assertThat(entry.notGoodCheckIds())
                        .containsExactly("representative.signature"));
    }

    /// NL's contact-person-identity decision has no evidence at all, so there is no suggestion to override: the
    /// acceptance is still recorded, and it is not an override.
    @Test
    void of_recordsAnEvidencelessDecisionWithNoSuggestionAndNoOverride() {
        var evaluation = Evaluation.evaluate(CheckView.of(new OnboardingRequest()),
                List.of(group("contact-person-identity")));

        var accepted = AcceptedDecision.of(evaluation);

        assertThat(accepted).singleElement()
                .satisfies(entry -> assertThat(entry.suggestedRollup()).isNull())
                .satisfies(entry -> assertThat(entry.overridden()).isFalse())
                .satisfies(entry -> assertThat(entry.notGoodCheckIds()).isEmpty());
    }

    @Test
    void overriddenIn_isEmptyWhenEveryDecisionWasSuggestedGreen() {
        var evaluation = Evaluation.evaluate(CheckView.of(new OnboardingRequest()),
                List.of(group("valid-registered-company", satisfied("registry.identifier")),
                        group("contact-person-identity")));

        assertThat(AcceptedDecision.overriddenIn(AcceptedDecision.of(evaluation))).isEmpty();
    }

    @Test
    void overriddenIn_namesOnlyTheDecisionsAcceptedAgainstANegativeSuggestion() {
        var evaluation = Evaluation.evaluate(CheckView.of(new OnboardingRequest()),
                List.of(group("valid-registered-company", satisfied("registry.identifier")),
                        group("contact-person-identity", awaitingJudgement("representative.identity")),
                        group("terms-and-conditions-accepted", missing("representative.signature"))));

        var overridden = AcceptedDecision.overriddenIn(AcceptedDecision.of(evaluation));

        assertThat(overridden).extracting(AcceptedDecision::decisionId)
                .containsExactly("contact-person-identity", "terms-and-conditions-accepted");
    }

    private static AttributeRequirement group(String decisionId, OnboardingRequirement... requirements) {
        return new AttributeRequirement(new BooleanAttributeId(decisionId, decisionId), List.of(requirements));
    }

    private static OnboardingRequirement satisfied(String checkId) {
        return new OnboardingRequirement(fixed(checkId, CheckOutcome.SATISFIED), Severity.ADVISORY, Severity.BLOCKS);
    }

    private static OnboardingRequirement awaitingJudgement(String checkId) {
        return new OnboardingRequirement(fixed(checkId, CheckOutcome.AWAITING_JUDGEMENT), Severity.ADVISORY,
                Severity.BLOCKS);
    }

    private static OnboardingRequirement missing(String checkId) {
        return new OnboardingRequirement(fixed(checkId, CheckOutcome.MISSING), Severity.ADVISORY, Severity.BLOCKS);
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
