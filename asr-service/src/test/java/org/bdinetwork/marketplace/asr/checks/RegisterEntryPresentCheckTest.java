package org.bdinetwork.marketplace.asr.checks;

import java.time.Instant;

import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.OnboardingRequirement;
import org.bdinetwork.asr.onboarding.Severity;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.marketplace.asr.checks.RegisterAttestationFixture.FOUND;
import static org.bdinetwork.marketplace.asr.checks.RegisterAttestationFixture.NOT_FOUND;

/// Plain POJO unit test of `register.entry-present`, judged from the newest register extract's `present` attestation on
/// the request's register identifier.
class RegisterEntryPresentCheckTest {

    private final RegisterAttestationFixture fixture = new RegisterAttestationFixture();
    private final OnboardingRequirement requirement = new OnboardingRequirement(new RegisterEntryPresentCheck(),
            Severity.ADVISORY, Severity.ADVISORY);

    @Test
    void evaluate_noRegisterEvidenceYet_pendingAndReadsNothing() {
        fixture.kvk();

        var result = requirement.evaluate(CheckView.of(fixture.request));

        assertThat(result.outcome()).isEqualTo(CheckOutcome.PENDING);
        assertThat(result.evidence()).isEmpty();
    }

    @Test
    void evaluate_approvedExtract_satisfiedReadingItsPresentAttestation() {
        var extract = fixture.registerExtract(fixture.kvk(), Evidence.Status.Approved, FOUND);

        var result = requirement.evaluate(CheckView.of(fixture.request));

        assertThat(result.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(result.evidence()).containsExactly(extract.present());
    }

    @Test
    void evaluate_extractAwaitingVerdict_pending() {
        var extract = fixture.registerExtract(fixture.kvk(), Evidence.Status.Pending, FOUND);

        var result = requirement.evaluate(CheckView.of(fixture.request));

        assertThat(result.outcome()).isEqualTo(CheckOutcome.PENDING);
        assertThat(result.evidence()).containsExactly(extract.present());
    }

    @Test
    void evaluate_registerFoundNoEntry_failed() {
        var extract = fixture.registerExtract(fixture.kvk(), Evidence.Status.Rejected, NOT_FOUND);

        var result = requirement.evaluate(CheckView.of(fixture.request));

        assertThat(result.outcome()).isEqualTo(CheckOutcome.FAILED);
        assertThat(result.evidence()).containsExactly(extract.present());
    }

    /// A register answer that found the entry no longer satisfies once its extract is rejected.
    @Test
    void evaluate_rejectedExtractThatFoundTheEntry_notSatisfied() {
        fixture.registerExtract(fixture.kvk(), Evidence.Status.Rejected, FOUND);

        assertThat(requirement.evaluate(CheckView.of(fixture.request)).outcome()).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void evaluate_kboIdentifier_readsTheBelgianExtract() {
        var extract = fixture.registerExtract(fixture.identifier(RegisterAttestationFixture.KBO, "0123456749"),
                Evidence.Status.Approved, FOUND);

        var result = requirement.evaluate(CheckView.of(fixture.request));

        assertThat(result.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(result.evidence()).containsExactly(extract.present());
    }

    @Test
    void evaluate_newerExtract_outranksAnOlderOne() {
        var kvk = fixture.kvk();
        fixture.registerExtract(kvk, Evidence.Status.Approved, FOUND, Instant.parse("2026-01-01T00:00:00Z"), null,
                false);
        var newer = fixture.registerExtract(kvk, Evidence.Status.Rejected, NOT_FOUND,
                Instant.parse("2026-02-01T00:00:00Z"), null, false);

        var result = requirement.evaluate(CheckView.of(fixture.request));

        assertThat(result.outcome()).isEqualTo(CheckOutcome.FAILED);
        assertThat(result.evidence()).containsExactly(newer.present());
    }

    @Test
    void evaluate_supersededAndDeletedExtracts_areIgnored() {
        var kvk = fixture.kvk();
        var live = fixture.registerExtract(kvk, Evidence.Status.Approved, FOUND,
                Instant.parse("2026-01-01T00:00:00Z"), null, false);
        fixture.registerExtract(kvk, Evidence.Status.Rejected, NOT_FOUND, Instant.parse("2026-02-01T00:00:00Z"),
                Instant.parse("2026-02-02T00:00:00Z"), false);
        fixture.registerExtract(kvk, Evidence.Status.Rejected, NOT_FOUND, Instant.parse("2026-03-01T00:00:00Z"), null,
                true);

        var result = requirement.evaluate(CheckView.of(fixture.request));

        assertThat(result.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(result.evidence()).containsExactly(live.present());
    }

    @Test
    void evaluate_approvedUploadedExtract_satisfiedReadingIt() {
        var upload = fixture.uploadedRegisterExtract(fixture.identifier(RegisterAttestationFixture.KBO, "0123456749"),
                Evidence.Status.Approved, Instant.parse("2026-01-01T00:00:00Z"));

        var result = requirement.evaluate(CheckView.of(fixture.request));

        assertThat(result.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(result.evidence()).containsExactly(upload);
    }

    /// The newest evidence decides across both types: a later automatic answer outranks an approved upload, and a later
    /// upload outranks an automatic answer.
    @Test
    void evaluate_newerAutomaticNotFound_outranksAnApprovedUpload() {
        var kbo = fixture.identifier(RegisterAttestationFixture.KBO, "0123456749");
        fixture.uploadedRegisterExtract(kbo, Evidence.Status.Approved, Instant.parse("2026-01-01T00:00:00Z"));
        var automatic = fixture.registerExtract(kbo, Evidence.Status.Rejected, NOT_FOUND,
                Instant.parse("2026-02-01T00:00:00Z"), null, false);

        var result = requirement.evaluate(CheckView.of(fixture.request));

        assertThat(result.outcome()).isEqualTo(CheckOutcome.FAILED);
        assertThat(result.evidence()).containsExactly(automatic.present());
    }

    @Test
    void evaluate_newerPendingUpload_outranksAnApprovedAutomaticExtract() {
        var kbo = fixture.identifier(RegisterAttestationFixture.KBO, "0123456749");
        fixture.registerExtract(kbo, Evidence.Status.Approved, FOUND, Instant.parse("2026-01-01T00:00:00Z"), null,
                false);
        var upload = fixture.uploadedRegisterExtract(kbo, Evidence.Status.Pending,
                Instant.parse("2026-02-01T00:00:00Z"));

        var result = requirement.evaluate(CheckView.of(fixture.request));

        assertThat(result.outcome()).isEqualTo(CheckOutcome.PENDING);
        assertThat(result.evidence()).containsExactly(upload);
    }

    @Test
    void evaluate_extractOnANonRegisterIdentifier_isNotRead() {
        fixture.registerExtract(fixture.identifier(RegisterAttestationFixture.VAT, "NL861785721B01"),
                Evidence.Status.Approved, FOUND);

        assertThat(requirement.evaluate(CheckView.of(fixture.request)).outcome()).isEqualTo(CheckOutcome.PENDING);
    }
}
