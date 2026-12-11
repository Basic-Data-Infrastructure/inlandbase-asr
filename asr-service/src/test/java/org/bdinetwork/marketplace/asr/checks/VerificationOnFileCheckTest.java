package org.bdinetwork.marketplace.asr.checks;

import java.time.Instant;

import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of `verification.on-file`: a matched eHerkenning evidence or an unflagged mandate satisfies it.
class VerificationOnFileCheckTest {

    private final SignatoryAttestationFixture fixture = new SignatoryAttestationFixture();
    private final VerificationOnFileCheck check = new VerificationOnFileCheck();

    @Test
    void checkId_isStable() {
        assertThat(check.checkId()).isEqualTo("verification.on-file");
    }

    @Test
    void withNoEvidence_isMissing() {
        assertThat(check.evaluate(CheckView.of(fixture.request)).outcome()).isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void withNoIdentifier_isNotApplicable() {
        assertThat(check.evaluate(CheckView.of(new OnboardingRequest())).outcome())
                .isEqualTo(CheckOutcome.NOT_APPLICABLE);
    }

    @Test
    void withAnApprovedEherkenning_isSatisfiedAndDeclaresIt() {
        var evidence = fixture.eherkenning(Evidence.Status.Approved, true);

        var finding = check.evaluate(CheckView.of(fixture.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(finding.attestations()).singleElement()
                .satisfies(read -> assertThat(read.evidenceId()).isEqualTo(evidence.id));
    }

    @Test
    void withARejectedEherkenning_isMissing() {
        fixture.eherkenning(Evidence.Status.Rejected, false);

        assertThat(check.evaluate(CheckView.of(fixture.request)).outcome()).isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void withAnExpiredEherkenning_isMissing() {
        fixture.eherkenning(Evidence.Status.Expired, true);

        assertThat(check.evaluate(CheckView.of(fixture.request)).outcome()).isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void whenAMatchedEherkenningIsFollowedByAMismatch_isMissing() {
        var earlier = Instant.parse("2026-01-01T10:00:00Z");
        fixture.eherkenning(Evidence.Status.Approved, true, earlier);
        fixture.eherkenning(Evidence.Status.Rejected, false, earlier.plusSeconds(60));

        assertThat(check.evaluate(CheckView.of(fixture.request)).outcome()).isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void whenAMismatchIsFollowedByAMatchedEherkenning_isSatisfiedAndDeclaresTheMatchedOne() {
        var earlier = Instant.parse("2026-01-01T10:00:00Z");
        fixture.eherkenning(Evidence.Status.Rejected, false, earlier);
        var matched = fixture.eherkenning(Evidence.Status.Approved, true, earlier.plusSeconds(60));

        var finding = check.evaluate(CheckView.of(fixture.request));

        assertThat(finding.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(finding.attestations()).singleElement()
                .satisfies(read -> assertThat(read.evidenceId()).isEqualTo(matched.id));
    }

    @Test
    void whenAMatchedEherkenningIsFollowedByAMismatchButAnUnflaggedMandateIsOnFile_isSatisfied() {
        var earlier = Instant.parse("2026-01-01T10:00:00Z");
        fixture.eherkenning(Evidence.Status.Approved, true, earlier);
        fixture.eherkenning(Evidence.Status.Rejected, false, earlier.plusSeconds(60));
        fixture.mandate(Evidence.Status.Pending);

        assertThat(check.evaluate(CheckView.of(fixture.request)).outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void withAPendingMandate_isSatisfied() {
        fixture.mandate(Evidence.Status.Pending);

        assertThat(check.evaluate(CheckView.of(fixture.request)).outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void withAnApprovedMandate_isSatisfied() {
        fixture.mandate(Evidence.Status.Approved);

        assertThat(check.evaluate(CheckView.of(fixture.request)).outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void withOnlyARejectedMandate_isMissing() {
        fixture.mandate(Evidence.Status.Rejected);

        assertThat(check.evaluate(CheckView.of(fixture.request)).outcome()).isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void withOnlyAnExpiredMandate_isMissing() {
        fixture.mandate(Evidence.Status.Expired);

        assertThat(check.evaluate(CheckView.of(fixture.request)).outcome()).isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void whenAReplacementSupersedesTheRejectedMandate_isSatisfied() {
        var rejected = fixture.mandate(Evidence.Status.Rejected);
        var replacement = fixture.mandate(Evidence.Status.Pending);
        rejected.supersededAt = Instant.now();
        rejected.supersededByEvidenceId = replacement.id;

        assertThat(check.evaluate(CheckView.of(fixture.request)).outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void aRegisterExtractDocumentAlone_isNotVerification() {
        fixture.registerExtractDocument(Evidence.Status.Pending);

        assertThat(check.evaluate(CheckView.of(fixture.request)).outcome()).isEqualTo(CheckOutcome.MISSING);
    }
}
