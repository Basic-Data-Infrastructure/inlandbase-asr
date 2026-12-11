package org.bdinetwork.marketplace.asr.checks;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;

import org.bdinetwork.asr.attribute.RegisterExtracts.RegisterView;
import org.bdinetwork.asr.attribute.RegisterExtractsStub;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckResult;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.OnboardingRequirement;
import org.bdinetwork.asr.onboarding.Severity;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.marketplace.asr.checks.RegisterAttestationFixture.FOUND;
import static org.bdinetwork.marketplace.asr.checks.RegisterAttestationFixture.NOT_FOUND;

/// Plain POJO unit test of `register.active`, judged from the newest register extract's `active` attestation on the
/// request's register identifier and, for an approved extract, the end date the register answered.
class RegisterActiveCheckTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 9, 26);

    private final RegisterAttestationFixture fixture = new RegisterAttestationFixture();

    @Test
    void evaluate_noRegisterEvidenceYet_pendingNeverFailed() {
        fixture.kvk();

        var result = evaluate();

        assertThat(result.outcome()).isEqualTo(CheckOutcome.PENDING);
        assertThat(result.evidence()).isEmpty();
    }

    @Test
    void evaluate_approvedOpenEndedRegistration_satisfiedReadingItsActiveAttestation() {
        var extract = fixture.registerExtract(fixture.kvk(), Evidence.Status.Approved, endingOn(null));

        var result = evaluate();

        assertThat(result.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(result.evidence()).containsExactly(extract.active());
    }

    @Test
    void evaluate_futureEndDate_stillRegisteredToday_satisfied() {
        fixture.registerExtract(fixture.kvk(), Evidence.Status.Approved, endingOn(TODAY.plusDays(30)));

        assertThat(evaluate().outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void evaluate_pastEndDate_deregisteredCompany_failedDiscrepancyForAdmin() {
        fixture.registerExtract(fixture.kvk(), Evidence.Status.Approved, endingOn(LocalDate.of(2001, 6, 21)));

        assertThat(evaluate().outcome()).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void evaluate_extractAwaitingVerdict_pending() {
        fixture.registerExtract(fixture.kvk(), Evidence.Status.Pending, FOUND);

        assertThat(evaluate().outcome()).isEqualTo(CheckOutcome.PENDING);
    }

    @Test
    void evaluate_registerFoundNoEntry_notApplicable() {
        var extract = fixture.registerExtract(fixture.kvk(), Evidence.Status.Rejected, NOT_FOUND);

        var result = evaluate();

        assertThat(result.outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
        assertThat(result.evidence()).containsExactly(extract.active());
    }

    /// A register answer with an open-ended registration no longer satisfies once its extract is rejected.
    @Test
    void evaluate_rejectedExtractThatFoundTheEntry_notSatisfied() {
        fixture.registerExtract(fixture.kvk(), Evidence.Status.Rejected, endingOn(null));

        assertThat(evaluate().outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
    }

    @Test
    void evaluate_expiredExtract_notApplicableLikeARejectedOne() {
        var extract = fixture.registerExtract(fixture.kvk(), Evidence.Status.Expired, endingOn(null));

        var result = evaluate();

        assertThat(result.outcome()).isEqualTo(CheckOutcome.NOT_APPLICABLE);
        assertThat(result.evidence()).containsExactly(extract.active());
    }

    @Test
    void evaluate_onlyExtractSupersededOrDeleted_pending() {
        var kvk = fixture.kvk();
        fixture.registerExtract(kvk, Evidence.Status.Approved, endingOn(null), Instant.parse("2026-01-01T00:00:00Z"),
                Instant.parse("2026-01-02T00:00:00Z"), false);
        fixture.registerExtract(kvk, Evidence.Status.Approved, endingOn(null), Instant.parse("2026-02-01T00:00:00Z"),
                null, true);

        var result = evaluate();

        assertThat(result.outcome()).isEqualTo(CheckOutcome.PENDING);
        assertThat(result.evidence()).isEmpty();
    }

    @Test
    void evaluate_supersededAndDeletedExtracts_olderLiveOneJudged() {
        var kvk = fixture.kvk();
        var live = fixture.registerExtract(kvk, Evidence.Status.Approved, endingOn(null),
                Instant.parse("2026-01-01T00:00:00Z"), null, false);
        fixture.registerExtract(kvk, Evidence.Status.Approved, endingOn(LocalDate.of(2001, 6, 21)),
                Instant.parse("2026-02-01T00:00:00Z"), Instant.parse("2026-02-02T00:00:00Z"), false);
        fixture.registerExtract(kvk, Evidence.Status.Approved, endingOn(LocalDate.of(2001, 6, 21)),
                Instant.parse("2026-03-01T00:00:00Z"), null, true);

        var result = evaluate();

        assertThat(result.outcome()).isEqualTo(CheckOutcome.SATISFIED);
        assertThat(result.evidence()).containsExactly(live.active());
    }

    @Test
    void evaluate_approvedExtractWithoutARecordedAnswer_pending() {
        fixture.registerExtract(fixture.kvk(), Evidence.Status.Approved, FOUND);

        var check = new RegisterActiveCheck(RegisterExtractsStub.noExtract(), clock());

        assertThat(check.evaluate(CheckView.of(fixture.request)).outcome()).isEqualTo(CheckOutcome.PENDING);
    }

    private CheckResult evaluate() {
        return new OnboardingRequirement(new RegisterActiveCheck(fixture.extracts(), clock()), Severity.ADVISORY,
                Severity.ADVISORY).evaluate(CheckView.of(fixture.request));
    }

    private static Clock clock() {
        return Clock.fixed(TODAY.atStartOfDay().toInstant(ZoneOffset.UTC), ZoneOffset.UTC);
    }

    private static RegisterView endingOn(@Nullable LocalDate registrationEndDate) {
        return new RegisterView("Enrich Now Probe B.V.", null, registrationEndDate);
    }
}
