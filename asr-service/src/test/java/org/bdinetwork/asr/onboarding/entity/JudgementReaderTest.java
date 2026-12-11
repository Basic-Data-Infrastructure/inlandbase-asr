package org.bdinetwork.asr.onboarding.entity;

import java.util.Set;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of the judgement reader itself — [OnboardingRequest#judgementFor] and
/// [OnboardingDecisionAttribute#liveJudgementEvidence] — independent of any one
/// [org.bdinetwork.asr.onboarding.OnboardingCheck] that reads through it.
///
/// @apiNote Separate from `RegisterManualJudgementCheckTest` on purpose: that class's subject is the check, this one's
///          is the shared reader every judgement-backed check goes through.
class JudgementReaderTest {

    /// A check id this ticket wires up to no check — the reader is keyed by check id, so it serves one all the same.
    private static final String UNWIRED_CHECK_ID = "terms.signatory-authorized";

    @Test
    void judgementFor_aCheckIdNoCheckIsWiredTo_readsItsLiveVerdict() {
        var request = requestWithJudgement(UNWIRED_CHECK_ID, Evidence.Status.Rejected);

        var judgement = request.judgementFor(UNWIRED_CHECK_ID);

        assertThat(judgement).isNotNull();
        assertThat(judgement.liveJudgementEvidence()).isPresent()
                .get().extracting(e -> e.validationStatus).isEqualTo(Evidence.Status.Rejected);
    }

    @Test
    void judgementFor_aCheckIdTheRequestCarriesNoJudgementFor_isNull() {
        var request = requestWithJudgement(UNWIRED_CHECK_ID, Evidence.Status.Approved);

        assertThat(request.judgementFor("some.other-check")).isNull();
    }

    private static OnboardingRequest requestWithJudgement(String checkId, Evidence.Status verdict) {
        var request = new OnboardingRequest();
        var attribute = new OnboardingDecisionAttribute();
        attribute.type = checkId;
        attribute.judgement = true;
        request.addDecisionAttribute(attribute);

        var evidence = new Evidence();
        evidence.type = EvidenceTypes.ADMIN_JUDGEMENT;
        evidence.source = Evidence.Source.ByAdmin;
        evidence.validationStatus = verdict;
        attribute.addEvidence(evidence, Set.of(AttestationType.JUDGED));

        return request;
    }
}
