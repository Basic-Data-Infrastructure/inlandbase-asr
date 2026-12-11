package org.bdinetwork.marketplace.asr.checks;

import java.time.Instant;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// `terms.signed` is the submit gate (TDR-CORE-0070): a live accepted signature counts whatever its judgement, unless
/// it was rejected, and the check declares every live signature attestation it read.
class TermsSignedCheckTest {

    private final TermsSignedCheck check = new TermsSignedCheck();
    private final SignedTermsFixture terms = new SignedTermsFixture();

    @Test
    void checkId_isTermsSigned() {
        assertThat(check.checkId()).isEqualTo("terms.signed");
    }

    @Test
    @DisplayName("no signature attribute: missing, read nothing")
    void evaluate_noSignatureAtAll_isMissingAndDeclaresNothing() {
        var finding = check.evaluate(CheckView.of(new OnboardingRequest()));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.MISSING);
        assertThat(finding.attestations()).isNotNull().isEmpty();
    }

    @Test
    @DisplayName("attribute without signature evidence: missing")
    void evaluate_attributeWithoutSignature_isMissing() {
        var finding = check.evaluate(CheckView.of(terms.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.MISSING);
        assertThat(finding.attestations()).isEmpty();
    }

    @Test
    @DisplayName("pending signature: satisfied, submit may go ahead")
    void evaluate_pendingSignature_isSatisfiedAndDeclaresIt() {
        var pending = terms.sign(Evidence.Status.Pending);

        var finding = check.evaluate(CheckView.of(terms.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(finding.attestations()).containsExactly(pending);
    }

    @Test
    @DisplayName("approved signature: satisfied")
    void evaluate_approvedSignature_isSatisfiedAndDeclaresIt() {
        var approved = terms.sign(Evidence.Status.Approved);

        var finding = check.evaluate(CheckView.of(terms.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(finding.attestations()).singleElement().satisfies(read -> {
            assertThat(read).isEqualTo(approved);
            assertThat(read.evidenceType()).isEqualTo(EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE);
            assertThat(read.attestationType()).isEqualTo(AttestationType.ACCEPTED);
        });
    }

    @Test
    @DisplayName("rejected signature: missing, still declared as read")
    void evaluate_rejectedSignature_isMissingAndDeclaresIt() {
        var rejected = terms.sign(Evidence.Status.Rejected);

        var finding = check.evaluate(CheckView.of(terms.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.MISSING);
        assertThat(finding.attestations()).containsExactly(rejected);
    }

    @Test
    @DisplayName("superseded and soft-deleted signatures: not read")
    void evaluate_supersededOrSoftDeletedSignature_isNotRead() {
        var now = Instant.now();
        terms.sign(Evidence.Status.Approved, now.minusSeconds(60), now, false);
        terms.sign(Evidence.Status.Approved, now.minusSeconds(30), null, true);
        var current = terms.sign(Evidence.Status.Pending, now, null, false);

        var finding = check.evaluate(CheckView.of(terms.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(finding.attestations()).containsExactly(current);
    }

    /// Un-ticking acceptance soft-deletes the attribute rather than removing it, and the mapped association is not
    /// filtered on `deleted`, so a withdrawn signature must not read as a live one.
    @Test
    @DisplayName("withdrawn signature attribute: missing")
    void evaluate_withdrawnSignatureAttribute_isMissing() {
        terms.sign(Evidence.Status.Approved);
        terms.signed.deleted = true;

        var finding = check.evaluate(CheckView.of(terms.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.MISSING);
        assertThat(finding.attestations()).isEmpty();
    }
}
