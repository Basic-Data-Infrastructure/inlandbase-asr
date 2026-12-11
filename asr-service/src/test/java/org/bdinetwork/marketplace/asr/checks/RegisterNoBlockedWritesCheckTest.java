package org.bdinetwork.marketplace.asr.checks;

import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.EnrichmentRuns.BlockedWrite;
import org.bdinetwork.asr.onboarding.EnrichmentRunsStub;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of `register.no-blocked-writes` (TDR-CORE-0008 Decision B3): judged offline from the latest
/// Enrichment Run. No run yet → **PENDING, never FAILED**; a run with no blocked writes → SATISFIED; a run that blocked
/// at least one identifier write (an enricher-derived value collided with a verified/admin-accepted identifier) → FAILED
/// — a discrepancy the admin decides on, never an auto-reject.
class RegisterNoBlockedWritesCheckTest {

    @Test
    void evaluate_noRunYet_pendingNeverFailed() {
        var check = new RegisterNoBlockedWritesCheck(EnrichmentRunsStub.noRun());

        assertThat(check.evaluate(CheckView.of(new OnboardingRequest())).outcome()).isEqualTo(CheckOutcome.PENDING);
    }

    @Test
    void evaluate_runWithNoBlockedWrites_satisfied() {
        var check = new RegisterNoBlockedWritesCheck(EnrichmentRunsStub.runWithNoBlockedWrites());

        assertThat(check.evaluate(CheckView.of(new OnboardingRequest())).outcome()).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void evaluate_runWithBlockedWrite_failedDiscrepancyForAdmin() {
        var check = new RegisterNoBlockedWritesCheck(
                EnrichmentRunsStub.runWithBlockedWrites(
                        new BlockedWrite("urn:iso6523:0106", "68750110", "12345678", "COLLISION")));

        assertThat(check.evaluate(CheckView.of(new OnboardingRequest())).outcome()).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    void checkId_isRegisterNoBlockedWrites() {
        assertThat(new RegisterNoBlockedWritesCheck(EnrichmentRunsStub.noRun()).checkId())
                .isEqualTo("register.no-blocked-writes");
    }
}
