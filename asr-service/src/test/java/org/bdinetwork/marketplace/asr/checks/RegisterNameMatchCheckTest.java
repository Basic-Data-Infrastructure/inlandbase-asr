package org.bdinetwork.marketplace.asr.checks;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

import org.bdinetwork.asr.attribute.RegisterExtracts.RegisterView;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckResult;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.OnboardingRequirement;
import org.bdinetwork.asr.onboarding.Severity;
import org.bdinetwork.marketplace.asr.vies.internal.VatValidationsImpl;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.marketplace.asr.checks.RegisterAttestationFixture.FOUND;
import static org.bdinetwork.marketplace.asr.checks.RegisterAttestationFixture.NOT_FOUND;

/// Plain POJO unit test of `register.name-match` (TDR-CORE-0008): judged from the register answer behind the newest
/// register extract's `present` attestation on the request's register identifier. No register evidence yet → **PENDING,
/// never FAILED**; normalised match (case, whitespace, punctuation ignored) → SATISFIED; a real name difference →
/// FAILED, a discrepancy for the admin (severity is the country evaluator's call).
class RegisterNameMatchCheckTest {

    private final RegisterAttestationFixture fixture = new RegisterAttestationFixture();

    @Test
    void evaluate_noRegisterEvidenceYet_pendingNeverFailed() {
        fixture.kvk();

        var result = evaluate("Enrich Now Probe B.V.");

        assertThat(result.outcome()).isEqualTo(CheckOutcome.PENDING);
        assertThat(result.evidence()).isEmpty();
    }

    @Test
    void evaluate_exactRegisterName_satisfiedReadingThePresentAttestation() {
        var extract = fixture.registerExtract(fixture.kvk(), Evidence.Status.Approved, named("Enrich Now Probe B.V."));

        var result = evaluate("Enrich Now Probe B.V.");

        assertThat(result.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(result.evidence()).containsExactly(extract.present());
    }

    @Test
    void evaluate_caseInsensitive_satisfied() {
        assertThat(outcomeAgainst(named("ENRICH NOW"), "enrich now")).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void evaluate_bvEqualsDotBV_satisfied() {
        assertThat(outcomeAgainst(named("Enrich Now B.V."), "Enrich Now BV")).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void evaluate_punctuationRemoved_satisfied() {
        assertThat(outcomeAgainst(named("Acme, Inc. (Global)"), "Acme Inc Global")).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void evaluate_diacriticsMatched_satisfied() {
        assertThat(outcomeAgainst(named("Service Public Fédéral"), "service public federal"))
                .isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void evaluate_differentName_failedDiscrepancyForAdmin() {
        assertThat(outcomeAgainst(named("Test BV Donald"), "Enrich Now Probe B.V.")).isEqualTo(CheckOutcome.FAILED);
    }

    /// A Belgian register answer carries multilingual, typed denominations. The intake name matching ANY of them — here
    /// a non-first alternative — is a match, not a discrepancy: a Walloon company legitimately submits its French name
    /// while the register lists the Dutch one first.
    @Test
    void evaluate_intakeMatchesNonFirstDenomination_satisfied() {
        assertThat(outcomeAgainst(belgianDenominations(), "Service Public Fédéral Economie"))
                .isEqualTo(CheckOutcome.SATISFIED);
    }

    /// Only a name matching NONE of the register's denominations is a real discrepancy.
    @Test
    void evaluate_intakeMatchesNoDenominationAtAll_failed() {
        assertThat(outcomeAgainst(belgianDenominations(), "Ander Bedrijf BV")).isEqualTo(CheckOutcome.FAILED);
    }

    /// A discontinued Belgian enterprise can be archived without any name; the check reports the discrepancy instead of
    /// crashing on the missing official name.
    @Test
    void evaluate_extractWithoutAnyName_failed() {
        assertThat(outcomeAgainst(new RegisterView(true, null, "Kade 5, 1111AA Testdorp", LocalDate.of(2011, 3, 23),
                List.of()), "Gestopte Onderneming BV")).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void evaluate_registerKnownButIntakeNameBlank_missing() {
        assertThat(outcomeAgainst(named("Test BV Donald"), " ")).isEqualTo(CheckOutcome.MISSING);
    }

    @Test
    void evaluate_extractAwaitingVerdict_pending() {
        fixture.registerExtract(fixture.kvk(), Evidence.Status.Pending, FOUND);

        assertThat(evaluate("Enrich Now Probe B.V.").outcome()).isEqualTo(CheckOutcome.PENDING);
    }

    @Test
    void evaluate_registerFoundNoEntry_notApplicable() {
        fixture.registerExtract(fixture.kvk(), Evidence.Status.Rejected, NOT_FOUND);

        assertThat(evaluate("Acme Corporation BV").outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
    }

    /// A register answer whose name matches no longer satisfies once its extract is rejected.
    @Test
    void evaluate_rejectedExtractWithAMatchingName_notSatisfied() {
        fixture.registerExtract(fixture.kvk(), Evidence.Status.Rejected, FOUND);

        assertThat(evaluate("Enrich Now Probe B.V.").outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
    }

    @Test
    void evaluate_matchesViesTraderName_satisfiedReadingBothAttestations() {
        var extract = fixture.registerExtract(fixture.kvk(), Evidence.Status.Approved,
                named("Different Legal Entity Holding"));
        var verdict = fixture.vatValidation(fixture.identifier(RegisterAttestationFixture.VAT, "NL861785721B01"),
                Evidence.Status.Approved, viesReason("Acme Corporation B.V."));

        var result = evaluateWithVies("Acme Corporation BV");

        assertThat(result.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(result.evidence()).containsExactly(extract.present(), verdict);
    }

    /// A VIES verdict an administrator rejected supports nothing, so its trader name is no match candidate; the verdict
    /// is still reported as read.
    @Test
    void evaluate_rejectedViesVerdictWithAMatchingName_failedStillReadingIt() {
        var extract = fixture.registerExtract(fixture.kvk(), Evidence.Status.Approved,
                named("Different Legal Entity Holding"));
        var verdict = fixture.vatValidation(vatIdentifier(), Evidence.Status.Rejected,
                viesReason("Acme Corporation B.V."));

        var result = evaluateWithVies("Acme Corporation BV");

        assertThat(result.outcome()).isEqualTo(CheckOutcome.FAILED);
        assertThat(result.evidence()).containsExactly(extract.present(), verdict);
    }

    @Test
    void evaluate_expiredViesVerdictWithAMatchingName_failedStillReadingIt() {
        var extract = fixture.registerExtract(fixture.kvk(), Evidence.Status.Approved,
                named("Different Legal Entity Holding"));
        var verdict = fixture.vatValidation(vatIdentifier(), Evidence.Status.Expired,
                viesReason("Acme Corporation B.V."));

        var result = evaluateWithVies("Acme Corporation BV");

        assertThat(result.outcome()).isEqualTo(CheckOutcome.FAILED);
        assertThat(result.evidence()).containsExactly(extract.present(), verdict);
    }

    @Test
    void evaluate_approvedViesVerdictWithAMatchingName_satisfiedReadingIt() {
        var extract = fixture.registerExtract(fixture.kvk(), Evidence.Status.Approved,
                named("Different Legal Entity Holding"));
        var verdict = fixture.vatValidation(vatIdentifier(), Evidence.Status.Approved,
                viesReason("Acme Corporation B.V."));

        var result = evaluateWithVies("Acme Corporation BV");

        assertThat(result.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(result.evidence()).containsExactly(extract.present(), verdict);
    }

    /// Only a rejected or expired verdict withdraws its trader name, so one still awaiting a verdict offers it as a
    /// match candidate.
    @Test
    void evaluate_viesVerdictAwaitingJudgementWithAMatchingName_satisfiedReadingIt() {
        var extract = fixture.registerExtract(fixture.kvk(), Evidence.Status.Approved,
                named("Different Legal Entity Holding"));
        var verdict = fixture.vatValidation(vatIdentifier(), Evidence.Status.Pending,
                viesReason("Acme Corporation B.V."));

        var result = evaluateWithVies("Acme Corporation BV");

        assertThat(result.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(result.evidence()).containsExactly(extract.present(), verdict);
    }

    @Test
    void evaluate_supersededAndDeletedViesVerdicts_areIgnored() {
        var extract = fixture.registerExtract(fixture.kvk(), Evidence.Status.Approved,
                named("Different Legal Entity Holding"));
        var vat = vatIdentifier();
        fixture.vatValidation(vat, Evidence.Status.Approved, viesReason("Acme Corporation B.V."),
                Instant.parse("2026-01-01T00:00:00Z"), Instant.parse("2026-01-02T00:00:00Z"), false);
        fixture.vatValidation(vat, Evidence.Status.Approved, viesReason("Acme Corporation B.V."),
                Instant.parse("2026-02-01T00:00:00Z"), null, true);

        var result = evaluateWithVies("Acme Corporation BV");

        assertThat(result.outcome()).isEqualTo(CheckOutcome.FAILED);
        assertThat(result.evidence()).containsExactly(extract.present());
    }

    @Test
    void evaluate_expiredExtractWithAMatchingName_notApplicable() {
        var extract = fixture.registerExtract(fixture.kvk(), Evidence.Status.Expired, FOUND);

        var result = evaluate("Enrich Now Probe B.V.");

        assertThat(result.outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
        assertThat(result.evidence()).containsExactly(extract.present());
    }

    @Test
    void evaluate_onlyExtractSupersededOrDeleted_pending() {
        var kvk = fixture.kvk();
        fixture.registerExtract(kvk, Evidence.Status.Approved, FOUND, Instant.parse("2026-01-01T00:00:00Z"),
                Instant.parse("2026-01-02T00:00:00Z"), false);
        fixture.registerExtract(kvk, Evidence.Status.Approved, FOUND, Instant.parse("2026-02-01T00:00:00Z"), null,
                true);

        var result = evaluate("Enrich Now Probe B.V.");

        assertThat(result.outcome()).isEqualTo(CheckOutcome.PENDING);
        assertThat(result.evidence()).isEmpty();
    }

    @Test
    void evaluate_supersededAndDeletedExtracts_olderLiveOneJudged() {
        var kvk = fixture.kvk();
        var live = fixture.registerExtract(kvk, Evidence.Status.Approved, FOUND,
                Instant.parse("2026-01-01T00:00:00Z"), null, false);
        fixture.registerExtract(kvk, Evidence.Status.Approved, named("Test BV Donald"),
                Instant.parse("2026-02-01T00:00:00Z"), Instant.parse("2026-02-02T00:00:00Z"), false);
        fixture.registerExtract(kvk, Evidence.Status.Approved, named("Test BV Donald"),
                Instant.parse("2026-03-01T00:00:00Z"), null, true);

        var result = evaluate("Enrich Now Probe B.V.");

        assertThat(result.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(result.evidence()).containsExactly(live.present());
    }

    @Test
    void evaluate_viesTraderNameMasked_doesNotMatchAndFails() {
        assertThat(outcomeWithViesName("---")).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void evaluate_viesTraderNameBlank_doesNotMatchAndFails() {
        assertThat(outcomeWithViesName("   ")).isEqualTo(CheckOutcome.FAILED);
    }

    private CheckOutcome outcomeWithViesName(String traderName) {
        fixture.registerExtract(fixture.kvk(), Evidence.Status.Approved, named("Different Legal Entity Holding"));
        fixture.vatValidation(fixture.identifier(RegisterAttestationFixture.VAT, "NL861785721B01"),
                Evidence.Status.Approved, viesReason(traderName));
        return evaluateWithVies("Acme Corporation BV").outcome();
    }

    private LegalEntityIdentifier vatIdentifier() {
        return fixture.identifier(RegisterAttestationFixture.VAT, "NL861785721B01");
    }

    private CheckOutcome outcomeAgainst(RegisterView answer, String legalName) {
        fixture.registerExtract(fixture.kvk(), Evidence.Status.Approved, answer);
        return evaluate(legalName).outcome();
    }

    private CheckResult evaluate(@Nullable String legalName) {
        return evaluate(new RegisterNameMatchCheck(fixture.extracts()), legalName);
    }

    private CheckResult evaluateWithVies(String legalName) {
        return evaluate(new RegisterNameMatchCheck(fixture.extracts(), new VatValidationsImpl()), legalName);
    }

    private CheckResult evaluate(RegisterNameMatchCheck check, @Nullable String legalName) {
        fixture.request.legalName = legalName;
        return new OnboardingRequirement(check, Severity.ADVISORY, Severity.ADVISORY)
                .evaluate(CheckView.of(fixture.request));
    }

    private static RegisterView named(String officialName) {
        return new RegisterView(officialName, "Kade 5, 1111AA Testdorp", null);
    }

    private static RegisterView belgianDenominations() {
        return new RegisterView("Federale Overheidsdienst Economie", "Kade 5, 1111AA Testdorp", null,
                List.of("Service public fédéral Economie", "FOD Economie"));
    }

    /// Returns the evidence `reason` the VIES step writes for a valid number with `traderName`.
    private static String viesReason(String traderName) {
        return "VIES: valid; name=" + traderName + "; consultation=CONSULT123";
    }
}
