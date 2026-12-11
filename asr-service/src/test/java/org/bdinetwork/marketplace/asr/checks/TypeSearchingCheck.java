package org.bdinetwork.marketplace.asr.checks;

import java.util.Map;
import java.util.Set;

import org.bdinetwork.asr.attribute.EvidenceService;
import org.bdinetwork.asr.onboarding.CheckFinding;
import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.OnboardingCheck;

/// A negative fixture for the no-type-search guard: a check that finds its evidence by asking the evidence store for
/// the newest row of a type across the request's identifiers. The guard must name it.
public class TypeSearchingCheck implements OnboardingCheck {

    private final EvidenceService evidenceService;

    public TypeSearchingCheck(EvidenceService evidenceService) {
        this.evidenceService = evidenceService;
    }

    @Override
    public String checkId() {
        return "fixture.type-searching";
    }

    @Override
    public CheckFinding evaluate(CheckView request) {
        var latest = evidenceService.latestControlEvidence(Map.of(request.requestId(), Set.of()));
        return CheckFinding.of(latest.isEmpty() ? CheckOutcome.PENDING : CheckOutcome.SATISFIED);
    }

    @Override
    public String defaultMessage() {
        return "Fixture check searching evidence by type";
    }
}
