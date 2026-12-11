package org.bdinetwork.asr.onboarding;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.audit.dto.AuditRecordResp;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.Rollup;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.dto.ApproveOnboardingReq;
import org.bdinetwork.asr.onboarding.dto.CheckOverrideReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// Accepting or rejecting a request writes one audit entry naming the decisions the admin answered against the
/// backend's own suggestion, with that suggestion and the checks that stood against it. The Evaluation behind it is
/// derived on demand and never persisted, so only a real round trip through Postgres proves the entry survives the
/// transaction. The decision acts write no decision row of their own: `DecisionRowsLifecycleIT` pins that.
///
/// The NL evaluator's declared set is the fixture: `contact-person-identity` has no evidence at all (no suggestion to
/// override) and `terms-and-conditions-accepted` rests on advisory checks awaiting judgement (amber, so an override),
/// which is why one clean approve exercises both edges at once.
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
class AttributeRequirementIdAcceptanceIT {

    private static final String SIGNING = "terms-and-conditions-accepted";

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingFixtures fixtures;

    private final Actor admin = new Actor(UUID.randomUUID());

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    void approve_writesExactlyOneAuditEntryCarryingTheReasonAndTheOverriddenDecisions() {
        var requestId = seed();

        transitions.approve(requestId, admin, new ApproveOnboardingReq("Signatory verified by phone",
                List.of(new CheckOverrideReq("terms.signatory-authorized", "Signatory verified by phone"))));

        var entries = auditEntriesFor(requestId, Status.Approved);
        assertThat(entries).hasSize(1);
        var payload = Objects.requireNonNull(entries.get(0).payload());
        assertThat(entries.get(0).performedBy()).isEqualTo(admin.sub().toString());
        assertThat(payload.path("note").asText()).isEqualTo("Signatory verified by phone");
        assertThat(decisionIdsIn(payload)).contains(SIGNING).doesNotContain("contact-person-identity");

        var signing = overriddenDecision(payload, SIGNING);
        assertThat(signing.path("suggestedRollup").asText()).isEqualTo(Rollup.WAITING.name());
        assertThat(signing.path("notGoodCheckIds")).isNotEmpty();
    }

    @Test
    void reject_auditsTheReasonAndTheOverriddenDecisions() {
        var requestId = seed();

        transitions.reject(requestId, admin, "Deed of incorporation does not name the applicant");

        var entries = auditEntriesFor(requestId, Status.Declined);
        assertThat(entries).hasSize(1);
        var payload = Objects.requireNonNull(entries.get(0).payload());
        assertThat(payload.path("note").asText()).isEqualTo("Deed of incorporation does not name the applicant");
        assertThat(decisionIdsIn(payload)).contains(SIGNING);
    }

    /// The suggestions a reject audits are the ones the admin was looking at, snapshotted before the request left
    /// `NeedsReview` — matching approve, whose own gates judge against that same pre-transition Evaluation. Every check
    /// in today's register reads data the transition leaves alone, so this passes either way at present; it is the
    /// contract lock for the day one is keyed off status, which is the case the ordering exists for.
    @Test
    void reject_auditsTheSuggestionsAsTheyStoodBeforeTheTransition() {
        var requestId = seed();
        var suggestedBefore = suggestionsOnTheWire(requestId);

        transitions.reject(requestId, admin, "Deed of incorporation does not name the applicant");

        var payload = Objects.requireNonNull(auditEntriesFor(requestId, Status.Declined).get(0).payload());
        assertThat(payload.path("overriddenDecisions")).isNotEmpty().allSatisfy(decision -> assertThat(
                decision.path("suggestedRollup").asText())
                .as("suggestion audited for %s", decision.path("decisionId").asText())
                .isEqualTo(suggestedBefore.get(decision.path("decisionId").asText())));
    }

    private static List<String> decisionIdsIn(JsonNode payload) {
        return payload.path("overriddenDecisions").findValuesAsText("decisionId");
    }

    private static JsonNode overriddenDecision(JsonNode payload, String decisionId) {
        for (var decision : payload.path("overriddenDecisions")) {
            if (decisionId.equals(decision.path("decisionId").asText())) {
                return decision;
            }
        }
        throw new AssertionError("No overridden decision " + decisionId + " in " + payload);
    }

    private List<AuditRecordResp> auditEntriesFor(UUID requestId, Status to) {
        return given().when().get("/v1/audit-records").then().statusCode(200).extract().body().jsonPath()
                .getList(".", AuditRecordResp.class).stream()
                .filter(record -> record.entityKey().equals(requestId.toString()) && record.payload() != null
                        && record.payload().path("to").asText().equals(to.name()))
                .toList();
    }

    /// The suggested rollup per decision as the read endpoint publishes it right now, keyed by decision id. Read over
    /// HTTP rather than through the evaluator, so it is the same value the admin's screen was showing.
    private Map<String, String> suggestionsOnTheWire(UUID requestId) {
        var body = given().when().get("/v1/onboarding-requests/" + requestId + "/evaluation").then().statusCode(200)
                .extract().body().jsonPath();
        var ids = body.getList("attributeRequirements.id", String.class);
        var rollups = body.getList("attributeRequirements.suggestedRollup", String.class);
        var suggestions = new LinkedHashMap<String, String>();
        for (int index = 0; index < ids.size(); index++) {
            suggestions.put(ids.get(index), rollups.get(index));
        }
        return suggestions;
    }

    private UUID seed() {
        return fixtures.aRequest().withoutSigningAuthority().withoutVerificationOnFile().in(Status.NeedsReview).id;
    }
}
