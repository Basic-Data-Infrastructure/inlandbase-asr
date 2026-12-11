package org.bdinetwork.marketplace.asr.checks;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.onboarding.CheckFinding;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.OnboardingCheck;

/// A negative fixture for the consumed-attestations guard: a check that reads the VIES verdict straight through
/// [AttestationReads], bypassing [EnrichedAttestations], and declares no consumed attestation. The guard must name it.
public class UndeclaredDirectVatReadingCheck implements OnboardingCheck {

    @Override
    public String checkId() {
        return "fixture.undeclared-direct-vat-reading";
    }

    @Override
    public CheckFinding evaluate(CheckView request) {
        var reads = AttestationReads.liveOf(AttestationReads.on(request.identifiers()),
                AttestationReads.of(EvidenceTypes.VAT_VALIDATION, AttestationType.ACTIVE));
        return CheckFinding.of(reads.isEmpty() ? CheckOutcome.PENDING : CheckOutcome.SATISFIED, reads);
    }

    @Override
    public String defaultMessage() {
        return "Fixture check reading the VIES verdict directly";
    }
}
