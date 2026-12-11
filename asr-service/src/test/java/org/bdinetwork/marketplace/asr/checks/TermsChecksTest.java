package org.bdinetwork.marketplace.asr.checks;

import java.util.Set;
import java.util.UUID;

import org.bdinetwork.asr.attribute.AttestationSupport;
import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of `terms.signatory-authorized` (ADR-00024, decision b), which reads the judged attestation on
/// the request's judgement attribute for this check id, through the shared mechanism every judgement-backed check uses
/// (see `RegisterManualJudgementCheckTest`). `terms.signed` has its own `TermsSignedCheckTest`.
class TermsChecksTest {

    private static final UUID JUDGEMENT_EVIDENCE_ID = UUID.fromString("00000000-0000-4000-8000-0000000d0001");

    private final TermsSignatoryAuthorizedCompositionCheck signatoryAuthorized = SignatoryAttestationFixture
            .compositionWithoutEvidence();

    @Test
    void signatoryAuthorized_checkId_isTermsSignatoryAuthorized() {
        assertThat(signatoryAuthorized.checkId()).isEqualTo("terms.signatory-authorized");
    }

    @Test
    void signatoryAuthorized_evaluate_withNoJudgementAndNoPath_isMissing() {
        assertThat(signatoryAuthorized.evaluate(CheckView.of(new OnboardingRequest())).outcome())
                .isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void signatoryAuthorized_evaluate_withApprovedJudgement_isSatisfied() {
        var request = requestWithSignatoryJudgement(Evidence.Status.Approved);

        assertThat(signatoryAuthorized.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void signatoryAuthorized_evaluate_withRejectedJudgement_isFailed() {
        var request = requestWithSignatoryJudgement(Evidence.Status.Rejected);

        assertThat(signatoryAuthorized.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void signatoryAuthorized_evaluate_withExpiredJudgement_isNoVerdict() {
        var request = requestWithSignatoryJudgement(Evidence.Status.Expired);

        assertThat(signatoryAuthorized.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.MISSING);
    }

    /// A judgement-backed check reads the judgement attribute, so it declares an empty list when none has been
    /// recorded, never `null`. A screen offering the admin a verdict has to be able to name what she examined.
    @Test
    void signatoryAuthorized_evaluate_withNoJudgement_declaresEmptyRatherThanNull() {
        assertThat(signatoryAuthorized.evaluate(CheckView.of(new OnboardingRequest())).attestations()).isNotNull()
                .isEmpty();
    }

    @Test
    void signatoryAuthorized_evaluate_withJudgement_declaresTheJudgedAttestation() {
        var request = requestWithSignatoryJudgement(Evidence.Status.Pending);

        assertThat(signatoryAuthorized.evaluate(CheckView.of(request)).attestations()).singleElement()
                .satisfies(read -> {
                    assertThat(read.evidenceId()).isEqualTo(JUDGEMENT_EVIDENCE_ID);
                    assertThat(read.evidenceType()).isEqualTo(EvidenceTypes.ADMIN_JUDGEMENT);
                    assertThat(read.attestationType()).isEqualTo(AttestationType.JUDGED);
                    assertThat(read.support()).isEqualTo(AttestationSupport.AwaitingJudgement);
                });
    }

    /// BE and DE keep the judgement-only check: with no judgement it awaits one, which is what offers the administrator
    /// her verdict on a country that has no path to signing authority.
    @Test
    void judgementOnlySignatoryAuthorized_evaluate_withNoJudgement_awaitsJudgement() {
        assertThat(new TermsSignatoryAuthorizedCheck().evaluate(CheckView.of(new OnboardingRequest())).outcome())
                .isEqualTo(CheckOutcome.AWAITING_JUDGEMENT);
    }

    @Test
    void judgementOnlySignatoryAuthorized_evaluate_withExpiredJudgement_awaitsJudgementAgain() {
        var request = requestWithSignatoryJudgement(Evidence.Status.Expired);

        assertThat(new TermsSignatoryAuthorizedCheck().evaluate(CheckView.of(request)).outcome())
                .isEqualTo(CheckOutcome.AWAITING_JUDGEMENT);
    }

    @Test
    void judgementOnlySignatoryAuthorized_evaluate_followsTheJudgement() {
        var check = new TermsSignatoryAuthorizedCheck();

        assertThat(check.evaluate(CheckView.of(requestWithSignatoryJudgement(Evidence.Status.Approved))).outcome())
                .isEqualTo(CheckOutcome.SATISFIED);
        assertThat(check.evaluate(CheckView.of(requestWithSignatoryJudgement(Evidence.Status.Rejected))).outcome())
                .isEqualTo(CheckOutcome.FAILED);
    }

    private static OnboardingRequest requestWithSignatoryJudgement(Evidence.Status verdict) {
        var request = new OnboardingRequest();
        var attribute = new OnboardingDecisionAttribute();
        attribute.type = "terms.signatory-authorized";
        attribute.judgement = true;
        request.addDecisionAttribute(attribute);

        var evidence = new Evidence();
        evidence.id = JUDGEMENT_EVIDENCE_ID;
        evidence.type = EvidenceTypes.ADMIN_JUDGEMENT;
        evidence.source = Evidence.Source.ByAdmin;
        evidence.validationStatus = verdict;
        attribute.addEvidence(evidence, Set.of(AttestationType.JUDGED));

        return request;
    }
}
