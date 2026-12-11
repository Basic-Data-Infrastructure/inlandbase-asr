package org.bdinetwork.asr.onboarding.dto;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.bdinetwork.asr.attribute.AttestationSupport;
import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence.Status;
import org.bdinetwork.asr.onboarding.AttestationRead;
import org.bdinetwork.asr.onboarding.AttributeRequirement;
import org.bdinetwork.asr.onboarding.BooleanAttributeId;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckResult;
import org.bdinetwork.asr.onboarding.EnrichmentRuns.StepStatus;
import org.bdinetwork.asr.onboarding.Evaluation;
import org.bdinetwork.asr.onboarding.OnboardingRequirement;
import org.bdinetwork.asr.onboarding.Severity;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

/// Projecting the admin's answers — the acceptance decisions' own attribute validation statuses — onto the evaluation
/// read. A plain POJO test: the projection is a pure mapping over an [Evaluation] and the answers, so it needs
/// no container.
class EvaluationRespTest {

    private static final UUID SIGNATURE_ATTESTATION_ID = UUID.fromString("00000000-0000-4000-8000-0000000a0001");

    private static final BooleanAttributeId ANSWERED = new BooleanAttributeId("terms-and-conditions-accepted",
            "Authorised");

    private static final BooleanAttributeId UNANSWERED = new BooleanAttributeId("contact-person-identity", "Contact");

    @Test
    void forAdmin_carriesTheAnswerOnItsOwnDecisionAndLeavesTheOthersPending() {
        var resp = EvaluationResp.forAdmin(evaluation(), Map.of(ANSWERED.id(), Status.Rejected), Severity.ADVISORY);

        assertThat(resp.attributeRequirements())
                .extracting(EvaluationResp.AttributeRequirementResp::id,
                        EvaluationResp.AttributeRequirementResp::validationStatus)
                .containsExactly(tuple(ANSWERED.id(), Status.Rejected), tuple(UNANSWERED.id(), Status.Pending));
    }

    /// An answer to a decision this evaluation does not declare is simply not projected — the read renders the
    /// evaluator's own decision set, never one widened by whatever happens to be stored.
    @Test
    void forAdmin_answerForAnUndeclaredDecision_isNotProjected() {
        var resp = EvaluationResp.forAdmin(evaluation(), Map.of("gone-since-last-release", Status.Verified),
                Severity.ADVISORY);

        assertThat(resp.attributeRequirements())
                .extracting(EvaluationResp.AttributeRequirementResp::validationStatus)
                .containsOnly(Status.Pending);
    }

    @Test
    void forAdmin_withNoAnswerAtAll_leavesEveryDecisionPending() {
        var resp = EvaluationResp.forAdmin(evaluation(), Map.of(), Severity.ADVISORY);

        assertThat(resp.attributeRequirements())
                .extracting(EvaluationResp.AttributeRequirementResp::validationStatus)
                .containsOnly(Status.Pending);
    }

    /// The applicant's read discloses no answer at all, which is a different thing from every decision
    /// being unanswered.
    @Test
    void forApplicant_disclosesNoStatusAtAll() {
        var resp = EvaluationResp.forApplicant(evaluation(), Severity.ADVISORY);

        assertThat(resp.attributeRequirements())
                .extracting(EvaluationResp.AttributeRequirementResp::validationStatus).containsOnlyNulls();
    }

    /// The attestations a check read ride the projection per check — attestation, evidence id, both types and the
    /// support — distinguishing the three representable states, and a check shared by two decisions carries them
    /// under both.
    @Test
    void forApplicant_checkWithAttestations_projectsWhatItReadUnderTheCheckRow() {
        var evidenceId = UUID.randomUUID();
        var found = new CheckResult("terms.signed", CheckOutcome.SATISFIED, Severity.ADVISORY, Severity.ADVISORY,
                "key", "message", List.of(signatureRead(evidenceId)), true);
        var noExpectation = new CheckResult("terms.signatory-authorized", CheckOutcome.SATISFIED, Severity.ADVISORY,
                Severity.ADVISORY, "key2", "message2", null, true);
        var requirement1 = requirementFor(found);
        var requirement2 = requirementFor(noExpectation);
        var evaluation = new Evaluation(List.of(found, noExpectation),
                List.of(new AttributeRequirement(ANSWERED, List.of(requirement1, requirement2))));

        var resp = EvaluationResp.forApplicant(evaluation, Severity.ADVISORY);

        var checks = resp.attributeRequirements().get(0).checks();
        assertThat(checks).extracting(EvaluationResp.CheckResultResp::checkId,
                EvaluationResp.CheckResultResp::evidence)
                .containsExactly(
                        tuple("terms.signed", List.of(signatureRead(evidenceId))),
                        tuple("terms.signatory-authorized", null));
    }

    @Test
    void forApplicant_checkSharedByTwoDecisions_carriesItsEvidenceUnderEach() {
        var evidenceId = UUID.randomUUID();
        var shared = new CheckResult("terms.signed", CheckOutcome.SATISFIED, Severity.ADVISORY, Severity.ADVISORY,
                "key", "message", List.of(signatureRead(evidenceId)), true);
        var requirement = requirementFor(shared);
        var evaluation = new Evaluation(List.of(shared), List.of(
                new AttributeRequirement(ANSWERED, List.of(requirement)),
                new AttributeRequirement(UNANSWERED, List.of(requirement))));

        var resp = EvaluationResp.forApplicant(evaluation, Severity.ADVISORY);

        for (var attributeRequirement : resp.attributeRequirements()) {
            assertThat(attributeRequirement.checks()).extracting(EvaluationResp.CheckResultResp::evidence)
                    .containsExactly(List.of(signatureRead(evidenceId)));
        }
    }

    /// `restatableByAdmin` and `overridableAtApproval` answer different questions, so one check can carry opposite
    /// values: this finding is the administrator's to restate, while its `BLOCKS_TECHNICAL` accept observation is one no
    /// country ceiling ever waves through at approval.
    @Test
    void forApplicant_restatableCheckThatNoCeilingOverrides_carriesTheTwoFlagsIndependently() {
        var result = new CheckResult("terms.signatory-authorized", CheckOutcome.AWAITING_JUDGEMENT, Severity.ADVISORY,
                Severity.BLOCKS_TECHNICAL, "key", "message", null, true);
        var evaluation = new Evaluation(List.of(result),
                List.of(new AttributeRequirement(ANSWERED, List.of(requirementFor(result)))));

        var resp = EvaluationResp.forApplicant(evaluation, Severity.BLOCKS);

        var check = resp.attributeRequirements().get(0).checks().get(0);
        assertThat(check.restatableByAdmin()).isTrue();
        assertThat(check.overridableAtApproval()).isFalse();
    }

    @Test
    void forAdmin_carriesTheAwaitedStepOnEveryRow() {
        var pending = new CheckResult("register.active", CheckOutcome.PENDING, Severity.ADVISORY, Severity.BLOCKS,
                "key", "message").withAwaitingStep("NlKvkEnricher");
        var evaluation = new Evaluation(List.of(pending),
                List.of(new AttributeRequirement(ANSWERED, List.of(requirementFor(pending)))));

        var resp = EvaluationResp.forAdmin(evaluation, Map.of(), Severity.ADVISORY);

        assertThat(resp.checks()).extracting(EvaluationResp.CheckResultResp::awaitingStep)
                .containsExactly("NlKvkEnricher");
        assertThat(resp.attributeRequirements().get(0).checks())
                .extracting(EvaluationResp.CheckResultResp::awaitingStep).containsExactly("NlKvkEnricher");
    }

    /// An admin reads why the awaited step has not delivered: its outcome on the latest run and the failure reason.
    @Test
    void forAdmin_carriesTheAwaitedStepsFailure() {
        var pending = new CheckResult("register.active", CheckOutcome.PENDING, Severity.ADVISORY, Severity.BLOCKS,
                "key", "message").withAwaitingStep("NlKvkEnricher")
                .withAwaitingStepFailure(StepStatus.FAILED, "register unavailable");
        var evaluation = new Evaluation(List.of(pending),
                List.of(new AttributeRequirement(ANSWERED, List.of(requirementFor(pending)))));

        var resp = EvaluationResp.forAdmin(evaluation, Map.of(), Severity.ADVISORY);

        assertThat(resp.checks()).extracting(EvaluationResp.CheckResultResp::awaitingStepOutcome,
                EvaluationResp.CheckResultResp::awaitingStepFailureReason)
                .containsExactly(tuple("FAILED", "register unavailable"));
    }

    /// The awaited step is how this deployment is configured, an administrator's concern, so a read that discloses no
    /// answers discloses no step, and no step failure, either.
    @Test
    void forApplicant_withholdsTheAwaitedStep() {
        var pending = new CheckResult("register.active", CheckOutcome.PENDING, Severity.ADVISORY, Severity.BLOCKS,
                "key", "message").withAwaitingStep("NlKvkEnricher")
                .withAwaitingStepFailure(StepStatus.FAILED, "register unavailable");
        var evaluation = new Evaluation(List.of(pending),
                List.of(new AttributeRequirement(ANSWERED, List.of(requirementFor(pending)))));

        var resp = EvaluationResp.forApplicant(evaluation, Severity.ADVISORY);

        assertThat(resp.checks()).extracting(EvaluationResp.CheckResultResp::awaitingStep).containsOnlyNulls();
        assertThat(resp.checks()).extracting(EvaluationResp.CheckResultResp::awaitingStepOutcome).containsOnlyNulls();
        assertThat(resp.checks()).extracting(EvaluationResp.CheckResultResp::awaitingStepFailureReason)
                .containsOnlyNulls();
        assertThat(resp.attributeRequirements().get(0).checks())
                .extracting(EvaluationResp.CheckResultResp::awaitingStep).containsOnlyNulls();
    }

    /// An [OnboardingRequirement] whose check's id matches the given result and whose `evaluate` reproduces it — the
    /// fixture the group-composition tests need without reaching into [Evaluation.evaluate].
    private static OnboardingRequirement requirementFor(CheckResult result) {
        return new OnboardingRequirement(new org.bdinetwork.asr.onboarding.OnboardingCheck() {
            @Override
            public String checkId() {
                return result.checkId();
            }

            @Override
            public org.bdinetwork.asr.onboarding.CheckFinding evaluate(
                    org.bdinetwork.asr.onboarding.CheckView request) {
                return org.bdinetwork.asr.onboarding.CheckFinding.of(result.outcome());
            }

            @Override
            public String defaultMessage() {
                return result.defaultMessage();
            }
        }, result.submitObs(), result.acceptObs());
    }

    /// Two evidenceless decisions: enough to prove the answer projection, and it keeps the fixture free of check
    /// plumbing the projection does not read.
    private static Evaluation evaluation() {
        return new Evaluation(List.of(), List.of(new AttributeRequirement(ANSWERED, List.of()),
                new AttributeRequirement(UNANSWERED, List.of())));
    }

    private static AttestationRead signatureRead(UUID evidenceId) {
        return new AttestationRead(SIGNATURE_ATTESTATION_ID, evidenceId, "TermsAndConditionsSignature",
                AttestationType.ACCEPTED, AttestationSupport.AwaitingJudgement);
    }
}
