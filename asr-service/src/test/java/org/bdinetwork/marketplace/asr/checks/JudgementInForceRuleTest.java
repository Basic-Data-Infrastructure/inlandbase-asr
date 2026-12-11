package org.bdinetwork.marketplace.asr.checks;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import static org.assertj.core.api.Assertions.assertThat;

/// The judgement-backed checks and the judgement write path each state which verdict is in force:
/// [JudgementFinding] through its attestation read, [OnboardingDecisionAttribute#liveJudgementEvidence()] over the
/// attribute's evidence. The partial unique index `uq_evidence_live_judgement` is keyed on the same rule, so a check
/// that disagreed with the write path would judge from a verdict the database no longer treats as live. Every
/// combination of status, soft delete and supersession must read the same on both sides.
class JudgementInForceRuleTest {

    private static final String CHECK_ID = "register.manual-judgement";

    static List<Arguments> verdictStates() {
        var states = new ArrayList<Arguments>();
        for (var status : Evidence.Status.values()) {
            for (var deleted : List.of(false, true)) {
                for (var superseded : List.of(false, true)) {
                    states.add(Arguments.of(status, deleted, superseded));
                }
            }
        }
        return states;
    }

    @ParameterizedTest(name = "{0}, deleted={1}, superseded={2}")
    @MethodSource("verdictStates")
    void theCheckAndTheWritePath_agreeOnWhetherAVerdictIsInForce(
            Evidence.Status status,
            boolean deleted,
            boolean superseded) {
        var request = new OnboardingRequest();
        var attribute = new OnboardingDecisionAttribute();
        attribute.type = CHECK_ID;
        attribute.judgement = true;
        request.addDecisionAttribute(attribute);
        attribute.addEvidence(verdict(status, deleted, superseded), Set.of(AttestationType.JUDGED));

        var read = JudgementFinding.of(CheckView.of(request), CHECK_ID).attestations();

        assertThat(read != null && !read.isEmpty()).isEqualTo(attribute.liveJudgementEvidence().isPresent());
    }

    private static Evidence verdict(Evidence.Status status, boolean deleted, boolean superseded) {
        var evidence = new Evidence();
        evidence.id = UUID.randomUUID();
        evidence.type = EvidenceTypes.ADMIN_JUDGEMENT;
        evidence.source = Evidence.Source.ByAdmin;
        evidence.validationStatus = status;
        evidence.deleted = deleted;
        evidence.supersededAt = superseded ? Instant.now() : null;
        return evidence;
    }
}
