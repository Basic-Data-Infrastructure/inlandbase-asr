package org.bdinetwork.asr.onboarding.internal;

import org.bdinetwork.asr.onboarding.internal.AuditingOnboardingRequestListener.StatusChange;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// Reading historical audit payloads back (COMP-696). The trail is append-only and [OnboardingActivityImpl] converts
/// every row through [StatusChange], so rows written before `overriddenDecisions` existed still have to deserialize —
/// which is what the record's compact constructor is for, and why it is not dead defensiveness.
class AuditStatusChangePayloadTest {

    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void aPreOverriddenDecisionsRow_deserializesWithAnEmptyList() throws Exception {
        var historical = """
                {"from":"NeedsReview","to":"Declined","note":"Not a transport operator","overrides":[]}
                """;

        var change = mapper.readValue(historical, StatusChange.class);

        assertThat(change.overriddenDecisions()).isEmpty();
        assertThat(change.to()).isEqualTo("Declined");
        assertThat(change.marker()).isNull();
    }

    @Test
    void aRowThatNamesItsOverriddenDecisions_keepsThem() throws Exception {
        var current = """
                {"from":"NeedsReview","to":"Approved","note":"The register agrees","overrides":[],
                 "overriddenDecisions":[{"decisionId":"terms-and-conditions-accepted","suggestedRollup":"ATTENTION",
                 "notGoodCheckIds":["terms.signed"]}]}
                """;

        var change = mapper.readValue(current, StatusChange.class);

        assertThat(change.overriddenDecisions()).singleElement()
                .satisfies(decision -> assertThat(decision.decisionId()).isEqualTo("terms-and-conditions-accepted"));
    }
}
