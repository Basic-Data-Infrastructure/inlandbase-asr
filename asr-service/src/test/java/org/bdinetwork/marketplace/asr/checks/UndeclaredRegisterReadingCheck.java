package org.bdinetwork.marketplace.asr.checks;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.onboarding.CheckFinding;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.OnboardingCheck;

/// A negative fixture for the consumed-attestations guard: a check that reads the register extract's attestation and
/// declares no consumed attestation. The guard must name it.
public class UndeclaredRegisterReadingCheck implements OnboardingCheck {

    @Override
    public String checkId() {
        return "fixture.undeclared-register-reading";
    }

    @Override
    public CheckFinding evaluate(CheckView request) {
        var extract = EnrichedAttestations.registerExtract(request, AttestationType.PRESENT);
        return CheckFinding.of(extract.isPresent() ? CheckOutcome.SATISFIED : CheckOutcome.PENDING,
                EnrichedAttestations.asReads(extract));
    }

    @Override
    public String defaultMessage() {
        return "Fixture check reading the register extract";
    }
}
