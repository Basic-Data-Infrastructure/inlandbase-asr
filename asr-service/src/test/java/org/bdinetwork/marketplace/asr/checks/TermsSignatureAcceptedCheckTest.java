package org.bdinetwork.marketplace.asr.checks;

import java.time.Instant;

import org.bdinetwork.asr.attribute.AttestationSupport;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// `terms.signature-accepted` reads the signature `terms.signed` reads, by its support (TDR-CORE-0070): approved
/// satisfies it, pending awaits the administrator, rejected or none is missing.
class TermsSignatureAcceptedCheckTest {

    private final TermsSignatureAcceptedCheck check = new TermsSignatureAcceptedCheck();
    private final SignedTermsFixture terms = new SignedTermsFixture();

    @Test
    void checkId_isTermsSignatureAccepted() {
        assertThat(check.checkId()).isEqualTo("terms.signature-accepted");
    }

    @Test
    @DisplayName("approved signature: satisfied")
    void evaluate_approvedSignature_isSatisfiedAndDeclaresIt() {
        var approved = terms.sign(Evidence.Status.Approved);

        var finding = check.evaluate(CheckView.of(terms.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(finding.attestations()).containsExactly(approved);
    }

    @Test
    @DisplayName("pending signature: awaits the admin's verdict")
    void evaluate_pendingSignature_awaitsJudgementAndDeclaresIt() {
        var pending = terms.sign(Evidence.Status.Pending);

        var finding = check.evaluate(CheckView.of(terms.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.AWAITING_JUDGEMENT);
        assertThat(finding.attestations()).singleElement()
                .satisfies(read -> assertThat(read.support()).isEqualTo(AttestationSupport.AwaitingJudgement))
                .isEqualTo(pending);
    }

    @Test
    @DisplayName("rejected signature: missing")
    void evaluate_rejectedSignature_isMissingAndDeclaresIt() {
        var rejected = terms.sign(Evidence.Status.Rejected);

        var finding = check.evaluate(CheckView.of(terms.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.MISSING);
        assertThat(finding.attestations()).containsExactly(rejected);
    }

    @Test
    @DisplayName("no signature: missing, read nothing")
    void evaluate_noSignature_isMissingAndDeclaresNothing() {
        var finding = check.evaluate(CheckView.of(new OnboardingRequest()));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.MISSING);
        assertThat(finding.attestations()).isNotNull().isEmpty();
    }

    @Test
    @DisplayName("superseded approval, live pending one: awaits the admin")
    void evaluate_supersededApprovalWithLivePendingSignature_awaitsJudgement() {
        var now = Instant.now();
        terms.sign(Evidence.Status.Approved, now.minusSeconds(60), now, false);
        terms.sign(Evidence.Status.Approved, now.minusSeconds(30), null, true);
        var current = terms.sign(Evidence.Status.Pending, now, null, false);

        var finding = check.evaluate(CheckView.of(terms.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.AWAITING_JUDGEMENT);
        assertThat(finding.attestations()).containsExactly(current);
    }
}
