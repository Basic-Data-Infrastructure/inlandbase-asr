package org.bdinetwork.marketplace.asr.checks;

import java.time.Instant;

import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckResult;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.OnboardingRequirement;
import org.bdinetwork.asr.onboarding.Severity;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.marketplace.asr.checks.RegisterAttestationFixture.FOUND;
import static org.bdinetwork.marketplace.asr.checks.RegisterAttestationFixture.VAT;

/// Plain POJO unit test of [IdentifierVatValidCheck], judged from the newest VIES verdict's `active` attestation on the
/// request's VAT identifier — no VAT identifier → NOT_APPLICABLE, approved (valid) → SATISFIED, rejected (invalid) →
/// FAILED, no verdict → PENDING — and never calling VIES.
class IdentifierVatValidCheckTest {

    private static final String VALID = "VIES: valid; name=Acme B.V.; consultation=CONSULT123";
    private static final String INVALID = "VIES: invalid";

    private final RegisterAttestationFixture fixture = new RegisterAttestationFixture();
    private final OnboardingRequirement requirement = new OnboardingRequirement(new IdentifierVatValidCheck(),
            Severity.ADVISORY, Severity.ADVISORY);

    @Test
    void evaluate_noVatIdentifierOnRequest_isNotApplicable() {
        fixture.registerExtract(fixture.kvk(), Evidence.Status.Approved, FOUND);

        var result = evaluate();

        assertThat(result.outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
        assertThat(result.evidence()).isEmpty();
    }

    @Test
    void evaluate_emptyRequest_isNotApplicable() {
        assertThat(evaluate().outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
    }

    @Test
    void evaluate_approvedVerdict_isSatisfiedReadingItsActiveAttestation() {
        var verdict = fixture.vatValidation(vat(), Evidence.Status.Approved, VALID);

        var result = evaluate();

        assertThat(result.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(result.evidence()).containsExactly(verdict);
    }

    @Test
    void evaluate_rejectedVerdict_isFailed() {
        var verdict = fixture.vatValidation(vat(), Evidence.Status.Rejected, INVALID);

        var result = evaluate();

        assertThat(result.outcome()).isEqualTo(CheckOutcome.FAILED);
        assertThat(result.evidence()).containsExactly(verdict);
    }

    /// VAT number present, but no Enrichment Run has validated one yet: PENDING — the machine-resolvable
    /// in-flight state.
    @Test
    void evaluate_vatIdentifierWithoutVerdict_isPending() {
        vat();

        var result = evaluate();

        assertThat(result.outcome()).isEqualTo(CheckOutcome.PENDING);
        assertThat(result.evidence()).isEmpty();
    }

    @Test
    void evaluate_verdictAwaitingJudgement_isPending() {
        fixture.vatValidation(vat(), Evidence.Status.Pending, VALID);

        assertThat(evaluate().outcome()).isEqualTo(CheckOutcome.PENDING);
    }

    @Test
    void evaluate_newerVerdict_outranksAnOlderOne() {
        var vat = vat();
        fixture.vatValidation(vat, Evidence.Status.Rejected, INVALID, Instant.parse("2026-01-01T00:00:00Z"));
        var newer = fixture.vatValidation(vat, Evidence.Status.Approved, VALID, Instant.parse("2026-02-01T00:00:00Z"));

        var result = evaluate();

        assertThat(result.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(result.evidence()).containsExactly(newer);
    }

    @Test
    void evaluate_expiredVerdict_isFailedLikeARejectedOne() {
        var verdict = fixture.vatValidation(vat(), Evidence.Status.Expired, VALID);

        var result = evaluate();

        assertThat(result.outcome()).isEqualTo(CheckOutcome.FAILED);
        assertThat(result.evidence()).containsExactly(verdict);
    }

    @Test
    void evaluate_onlyVerdictSupersededOrDeleted_isPending() {
        var vat = vat();
        fixture.vatValidation(vat, Evidence.Status.Approved, VALID, Instant.parse("2026-01-01T00:00:00Z"),
                Instant.parse("2026-01-02T00:00:00Z"), false);
        fixture.vatValidation(vat, Evidence.Status.Approved, VALID, Instant.parse("2026-02-01T00:00:00Z"), null, true);

        var result = evaluate();

        assertThat(result.outcome()).isEqualTo(CheckOutcome.PENDING);
        assertThat(result.evidence()).isEmpty();
    }

    @Test
    void evaluate_supersededAndDeletedVerdicts_olderLiveOneJudged() {
        var vat = vat();
        var live = fixture.vatValidation(vat, Evidence.Status.Approved, VALID, Instant.parse("2026-01-01T00:00:00Z"));
        fixture.vatValidation(vat, Evidence.Status.Rejected, INVALID, Instant.parse("2026-02-01T00:00:00Z"),
                Instant.parse("2026-02-02T00:00:00Z"), false);
        fixture.vatValidation(vat, Evidence.Status.Rejected, INVALID, Instant.parse("2026-03-01T00:00:00Z"), null,
                true);

        var result = evaluate();

        assertThat(result.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(result.evidence()).containsExactly(live);
    }

    @Test
    void checkId_isIdentifierVatValid() {
        assertThat(new IdentifierVatValidCheck().checkId()).isEqualTo("identifier.vat-valid");
    }

    private org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier vat() {
        return fixture.identifier(VAT, "NL123456789B01");
    }

    private CheckResult evaluate() {
        return requirement.evaluate(CheckView.of(fixture.request));
    }
}
