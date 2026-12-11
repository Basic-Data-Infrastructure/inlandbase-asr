package org.bdinetwork.asr.attribute.dto;

import java.time.Instant;
import java.util.Map;

import org.bdinetwork.asr.attribute.entity.Evidence;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of [EvidenceDetailsResp#of]: the summary carries the evidence's own status, which is the only
/// field that tells an expired step-up from a pending one — `matched` and `flagged` are false for both.
class EvidenceDetailsRespTest {

    @ParameterizedTest
    @EnumSource(Evidence.Status.class)
    @DisplayName("summary reports the evidence's own status, and matched/flagged only for Approved/Rejected")
    void of_reportsTheEvidencesOwnStatus(Evidence.Status status) {
        var summary = EvidenceDetailsResp.of(evidence(status), "SUBSTANTIAL", Map.of());

        assertThat(summary.status()).isEqualTo(status);
        assertThat(summary.matched()).isEqualTo(status == Evidence.Status.Approved);
        assertThat(summary.flagged()).isEqualTo(status == Evidence.Status.Rejected);
    }

    private static Evidence evidence(Evidence.Status status) {
        var evidence = new Evidence();
        evidence.type = "EHerkenning";
        evidence.validationStatus = status;
        evidence.createdAt = Instant.parse("2026-07-05T00:00:00Z");
        return evidence;
    }
}
