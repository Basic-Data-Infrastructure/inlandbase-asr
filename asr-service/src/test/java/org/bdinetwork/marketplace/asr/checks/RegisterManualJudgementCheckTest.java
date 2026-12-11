package org.bdinetwork.marketplace.asr.checks;

import java.time.Instant;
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

/// Plain POJO unit test of the admin-judgement mechanism as read by `register.manual-judgement`, the first of its two
/// intended consumers. Every case builds an [OnboardingRequest] graph in memory and never touches the database: the
/// check itself persists nothing and reads only the request and its evidence.
class RegisterManualJudgementCheckTest {

    private static final String CHECK_ID = "register.manual-judgement";

    private static final UUID JUDGEMENT_EVIDENCE_ID = UUID.fromString("00000000-0000-4000-8000-0000000d0002");

    /// A check id this ticket does not wire up to a judgement — used only to prove the reader is keyed by check id, not
    /// special-cased to `register.manual-judgement`.
    private static final String OTHER_CHECK_ID = "terms.signatory-authorized";

    private final RegisterManualJudgementCheck check = new RegisterManualJudgementCheck();

    @Test
    void checkId_isRegisterManualJudgement() {
        assertThat(check.checkId()).isEqualTo(CHECK_ID);
    }

    @Test
    void evaluate_withNoJudgement_awaitsJudgement() {
        assertThat(check.evaluate(CheckView.of(new OnboardingRequest())).outcome())
                .isEqualTo(CheckOutcome.AWAITING_JUDGEMENT);
    }

    @Test
    void evaluate_withApprovedJudgement_isSatisfied() {
        var request = requestWithJudgement(CHECK_ID, Evidence.Status.Approved);

        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void evaluate_withRejectedJudgement_isFailed() {
        var request = requestWithJudgement(CHECK_ID, Evidence.Status.Rejected);

        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void evaluate_withExpiredJudgement_awaitsJudgementAgain() {
        var request = requestWithJudgement(CHECK_ID, Evidence.Status.Expired);

        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.AWAITING_JUDGEMENT);
    }

    /// Negative control: evidence of another type on the same judgement attribute is not a verdict.
    @Test
    void evaluate_withEvidenceOfAnotherType_awaitsJudgement() {
        var request = new OnboardingRequest();
        var attribute = judgementAttribute(CHECK_ID);
        request.addDecisionAttribute(attribute);
        attribute.addEvidence(evidence(EvidenceTypes.REGISTER_EXTRACT, Evidence.Status.Approved, false),
                Set.of(AttestationType.JUDGED));

        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.AWAITING_JUDGEMENT);
    }

    /// Negative control: a soft-deleted judgement evidence row is not live.
    @Test
    void evaluate_withSoftDeletedJudgementEvidence_awaitsJudgement() {
        var request = new OnboardingRequest();
        var attribute = judgementAttribute(CHECK_ID);
        request.addDecisionAttribute(attribute);
        attribute.addEvidence(evidence(EvidenceTypes.ADMIN_JUDGEMENT, Evidence.Status.Approved, true),
                Set.of(AttestationType.JUDGED));

        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.AWAITING_JUDGEMENT);
    }

    /// Negative control: a superseded judgement evidence row is not live.
    @Test
    void evaluate_withSupersededJudgementEvidence_awaitsJudgement() {
        var request = new OnboardingRequest();
        var attribute = judgementAttribute(CHECK_ID);
        request.addDecisionAttribute(attribute);
        var superseded = evidence(EvidenceTypes.ADMIN_JUDGEMENT, Evidence.Status.Approved, false);
        superseded.supersededAt = Instant.now();
        attribute.addEvidence(superseded, Set.of(AttestationType.JUDGED));

        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.AWAITING_JUDGEMENT);
    }

    /// Negative control: a judgement keyed to a different check id is invisible to this one.
    @Test
    void evaluate_withJudgementForADifferentCheck_awaitsJudgement() {
        var request = requestWithJudgement(OTHER_CHECK_ID, Evidence.Status.Approved);

        assertThat(check.evaluate(CheckView.of(request)).outcome()).isEqualTo(CheckOutcome.AWAITING_JUDGEMENT);
    }

    /// The judgement attribute is where the administrator's verdict is recorded, so this check declares what it read
    /// there rather than the `null` of a check that reads no attestations at all.
    @Test
    void evaluate_withNoJudgement_declaresEmptyRatherThanNull() {
        assertThat(check.evaluate(CheckView.of(new OnboardingRequest())).attestations()).isNotNull().isEmpty();
    }

    @Test
    void evaluate_withJudgement_declaresTheJudgedAttestation() {
        var request = requestWithJudgement(CHECK_ID, Evidence.Status.Rejected);

        assertThat(check.evaluate(CheckView.of(request)).attestations()).singleElement().satisfies(read -> {
            assertThat(read.evidenceId()).isEqualTo(JUDGEMENT_EVIDENCE_ID);
            assertThat(read.evidenceType()).isEqualTo(EvidenceTypes.ADMIN_JUDGEMENT);
            assertThat(read.attestationType()).isEqualTo(AttestationType.JUDGED);
            assertThat(read.support()).isEqualTo(AttestationSupport.Unsupported);
        });
    }

    /// Negative control: a soft-deleted judgement is not read, so it is not declared.
    @Test
    void evaluate_withSoftDeletedJudgement_declaresNothing() {
        var request = new OnboardingRequest();
        var attribute = judgementAttribute(CHECK_ID);
        request.addDecisionAttribute(attribute);
        attribute.addEvidence(evidence(EvidenceTypes.ADMIN_JUDGEMENT, Evidence.Status.Approved, true),
                Set.of(AttestationType.JUDGED));

        assertThat(check.evaluate(CheckView.of(request)).attestations()).isEmpty();
    }

    /// An expired verdict is no verdict: the check waits for a new one and does not claim to have read the old one.
    @Test
    void evaluate_withExpiredJudgement_declaresNothing() {
        var request = requestWithJudgement(CHECK_ID, Evidence.Status.Expired);

        assertThat(check.evaluate(CheckView.of(request)).attestations()).isEmpty();
    }

    private static OnboardingRequest requestWithJudgement(String checkId, Evidence.Status verdict) {
        var request = new OnboardingRequest();
        var attribute = judgementAttribute(checkId);
        request.addDecisionAttribute(attribute);
        attribute.addEvidence(evidence(EvidenceTypes.ADMIN_JUDGEMENT, verdict, false), Set.of(AttestationType.JUDGED));
        return request;
    }

    private static OnboardingDecisionAttribute judgementAttribute(String checkId) {
        var attribute = new OnboardingDecisionAttribute();
        attribute.type = checkId;
        attribute.judgement = true;
        return attribute;
    }

    private static Evidence evidence(String type, Evidence.Status status, boolean deleted) {
        var evidence = new Evidence();
        evidence.id = JUDGEMENT_EVIDENCE_ID;
        evidence.type = type;
        evidence.source = Evidence.Source.ByAdmin;
        evidence.validationStatus = status;
        evidence.deleted = deleted;
        return evidence;
    }
}
