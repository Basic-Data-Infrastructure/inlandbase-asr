package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence.Status;
import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.AuditRecorder;
import org.bdinetwork.asr.audit.AuditRecords;
import org.bdinetwork.asr.audit.dto.AuditEntryResp;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.endsWith;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.ValidatableResponse;

/// An admin's answer to an acceptance decision that goes against the decision's advice is an audited override: it needs
/// a reason, and it lands on the audit trail with the reason and the checks it overrode. A verify is bounded like
/// approve, by the country's override ceiling. Every assertion is a real answer over HTTP and a real audit row read
/// back, so only the database tier proves it.
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "4c2d9e1f-0a3b-4c5d-8e6f-7a8b9c0d1e2f", roles = Roles.ASSOCIATION_ADMIN)
class DecisionAnswerOverrideIT {

    private static final String PATH = "/v1/onboarding-requests";

    private static final String ADMIN_SUB = "4c2d9e1f-0a3b-4c5d-8e6f-7a8b9c0d1e2f";

    private static final String SIGNING = "terms-and-conditions-accepted";

    private static final String COMPANY = "valid-registered-company";

    private static final String REASON = "Checked the deed of incorporation by hand";

    private static final SchemeUri SCHEME_EUID = new SchemeUri("urn:bdi:legal-id:euid");

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    AuditRecords auditRecords;

    @Inject
    AuditRecorder auditRecorder;

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    // --- an answer against the advice needs a reason ---

    @Test
    void verify_ofADecisionAdvisedAgainst_withoutAReason_isRefused() {
        var requestId = nlRequest();
        assertThat(advice(requestId, SIGNING)).isNotEqualTo("GREEN");

        answer(requestId, SIGNING, "verify", null).statusCode(400).body("type", endsWith("reason-required"));

        assertThat(answerOf(requestId, SIGNING)).isEqualTo(Status.Pending.name());
        assertThat(decisionAudit(requestId)).isEmpty();
    }

    @Test
    void verify_ofADecisionAdvisedAgainst_withABlankReason_isRefused() {
        var requestId = nlRequest();

        answer(requestId, SIGNING, "verify", "   ").statusCode(400).body("type", endsWith("reason-required"));

        assertThat(answerOf(requestId, SIGNING)).isEqualTo(Status.Pending.name());
    }

    @Test
    void verify_ofADecisionAdvisedAgainst_withAReason_isAnAuditedOverride() {
        var requestId = nlRequest();
        var notGood = notGoodCheckIds(requestId, SIGNING);
        assertThat(notGood).isNotEmpty();

        answer(requestId, SIGNING, "verify", REASON).statusCode(204);

        assertThat(answerOf(requestId, SIGNING)).isEqualTo(Status.Verified.name());
        var audit = decisionAudit(requestId);
        assertThat(audit).singleElement().satisfies(entry -> {
            assertThat(entry.performedBy()).isEqualTo(ADMIN_SUB);
            assertThat(payloadOf(entry).get("decisionId").asText()).isEqualTo(SIGNING);
            assertThat(payloadOf(entry).get("to").asText()).isEqualTo(Status.Verified.name());
            assertThat(payloadOf(entry).get("reason").asText()).isEqualTo(REASON);
            assertThat(entry.reason()).as("the override reason sits on the record itself (TDR-CORE-0080)")
                    .isEqualTo(REASON);
            assertThat(textsOf(entry, "overriddenCheckIds")).containsExactlyElementsOf(notGood);
        });
    }

    @Test
    void reject_ofADecisionAdvisedFor_withoutAReason_isRefused() {
        var requestId = deRequest(Status.Verified);
        assertThat(advice(requestId, COMPANY)).isEqualTo("GREEN");

        answer(requestId, COMPANY, "reject", null).statusCode(400).body("type", endsWith("reason-required"));

        assertThat(answerOf(requestId, COMPANY)).isEqualTo(Status.Pending.name());
    }

    @Test
    void reject_ofADecisionAdvisedFor_withAReason_isAnAuditedOverrideOfNoCheck() {
        var requestId = deRequest(Status.Verified);

        answer(requestId, COMPANY, "reject", REASON).statusCode(204);

        assertThat(answerOf(requestId, COMPANY)).isEqualTo(Status.Rejected.name());
        assertThat(decisionAudit(requestId)).singleElement().satisfies(entry -> {
            assertThat(payloadOf(entry).get("reason").asText()).isEqualTo(REASON);
            assertThat(entry.reason()).isEqualTo(REASON);
            assertThat(textsOf(entry, "overriddenCheckIds")).isEmpty();
        });
    }

    // --- an answer that agrees with the advice still carries its reason, without overriding ---

    @Test
    void verify_ofADecisionAdvisedFor_keepsItsReason_withoutOverriding() {
        var requestId = deRequest(Status.Verified);

        answer(requestId, COMPANY, "verify", REASON).statusCode(204);

        assertThat(decisionAudit(requestId)).singleElement().satisfies(entry -> {
            assertThat(payloadOf(entry).get("reason").isNull()).isTrue();
            assertThat(payloadOf(entry).get("verdictReason").asText()).isEqualTo(REASON);
            assertThat(textsOf(entry, "overriddenCheckIds")).isEmpty();
        });
    }

    @Test
    void reject_ofADecisionAdvisedAgainst_keepsItsReason_withoutOverriding() {
        var requestId = nlRequest();

        answer(requestId, SIGNING, "reject", REASON).statusCode(204);

        assertThat(answerOf(requestId, SIGNING)).isEqualTo(Status.Rejected.name());
        assertThat(decisionAudit(requestId)).singleElement()
                .satisfies(entry -> assertThat(textsOf(entry, "overriddenCheckIds")).isEmpty());
    }

    /// A decision with no backing check carries no advice, so either answer agrees with it.
    @Test
    void anAnswerToADecisionWithoutAdvice_overridesNothing() {
        var requestId = nlRequest();
        assertThat(advice(requestId, "contact-person-identity")).isNull();

        answer(requestId, "contact-person-identity", "verify", REASON).statusCode(204);
        answer(requestId, "contact-person-identity", "reject", REASON).statusCode(204);
    }

    // --- a verify is bounded by the country's override ceiling, as approve is ---

    /// DE keeps its ceiling at ADVISORY, and composes `identifier.euid.verified` at BLOCKS on `acceptObs`: approve
    /// refuses over it, so a verify of the decision it backs is refused too, reason or not.
    @Test
    void verify_overAFailingCheckAboveTheCeiling_isRefused_de() {
        var requestId = deRequest(Status.Pending);
        assertThat(notGoodCheckIds(requestId, COMPANY)).containsExactly("identifier.euid.verified");

        answer(requestId, COMPANY, "verify", REASON).statusCode(409);

        assertThat(answerOf(requestId, COMPANY)).isEqualTo(Status.Pending.name());
        assertThat(decisionAudit(requestId)).isEmpty();
    }

    /// The ceiling bounds only a verify: rejecting that same decision agrees with its advice.
    @Test
    void reject_overAFailingCheckAboveTheCeiling_goesThrough_de() {
        var requestId = deRequest(Status.Pending);

        answer(requestId, COMPANY, "reject", REASON).statusCode(204);

        assertThat(answerOf(requestId, COMPANY)).isEqualTo(Status.Rejected.name());
    }

    /// NL raises its ceiling to BLOCKS, so the same failing EUID leaves the verify an override the admin may make.
    @Test
    void verify_overAFailingEuid_withAReason_goesThrough_nl() {
        var requestId = fixtures.aRequest().withoutSigningAuthority()
                .identifier(new SchemeUri("urn:iso6523:0106"), OnboardingFixtures.uniqueKvkNumber(), Status.Verified)
                .identifier(SCHEME_EUID, "NLNHR." + OnboardingFixtures.uniqueKvkNumber(), Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview).id;
        assertThat(notGoodCheckIds(requestId, COMPANY)).contains("identifier.euid.verified");

        answer(requestId, COMPANY, "verify", REASON).statusCode(204);

        assertThat(decisionAudit(requestId)).singleElement().satisfies(entry -> assertThat(
                textsOf(entry, "overriddenCheckIds")).containsExactlyElementsOf(notGoodCheckIds(requestId, COMPANY)));
    }

    /// BE raises its ceiling to BLOCKS too.
    @Test
    void verify_overAFailingEuid_withAReason_goesThrough_be() {
        var requestId = fixtures.aRequest().withoutSigningAuthority().country("BE")
                .identifier(new SchemeUri("urn:iso6523:0208"), "0" + OnboardingFixtures.uniqueKvkNumber(),
                        Status.Verified)
                .identifier(SCHEME_EUID, "BEKBOBCE." + OnboardingFixtures.uniqueKvkNumber(), Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview).id;
        assertThat(notGoodCheckIds(requestId, COMPANY)).contains("identifier.euid.verified");

        answer(requestId, COMPANY, "verify", REASON).statusCode(204);

        assertThat(answerOf(requestId, COMPANY)).isEqualTo(Status.Verified.name());
    }

    /// No ceiling admits BLOCKS_TECHNICAL: a request without any identifier fails `identifier.present` there, in
    /// every country.
    @Test
    void verify_overABlocksTechnicalCheck_isRefusedInEveryCountry() {
        for (var country : List.of("NL", "BE", "DE")) {
            var requestId = fixtures.aRequest().withoutSigningAuthority().country(country).withoutIdentifier()
                    .in(OnboardingRequest.Status.NeedsReview).id;
            assertThat(notGoodCheckIds(requestId, COMPANY)).as(country).contains("identifier.present");

            answer(requestId, COMPANY, "verify", REASON).statusCode(409);

            assertThat(answerOf(requestId, COMPANY)).as(country).isEqualTo(Status.Pending.name());
        }
    }

    // --- the activity feed reads an override back ---

    @Test
    void activity_ofAVerifyAgainstTheAdvice_carriesTheOverrideReasonAndTheOverriddenChecks() {
        var requestId = nlRequest();
        var notGood = notGoodCheckIds(requestId, SIGNING);

        answer(requestId, SIGNING, "verify", REASON).statusCode(204);

        var event = decisionActivity(requestId);
        assertThat(event.get("kind")).isEqualTo("decision-verified");
        assertThat(event.get("reason")).isEqualTo(SIGNING);
        assertThat(event.get("overrideReason")).isEqualTo(REASON);
        assertThat(event.get("overriddenCheckIds")).isEqualTo(notGood);
    }

    /// A reject against a GREEN advice overrides no check, so only its reason reads back.
    @Test
    void activity_ofARejectAgainstTheAdvice_carriesTheOverrideReasonAlone() {
        var requestId = deRequest(Status.Verified);

        answer(requestId, COMPANY, "reject", REASON).statusCode(204);

        var event = decisionActivity(requestId);
        assertThat(event.get("overrideReason")).isEqualTo(REASON);
        assertThat(event.get("overriddenCheckIds")).isNull();
    }

    /// A reason sent with an answer that agrees with the advice is no override reason.
    @Test
    void activity_ofAnAnswerAgreeingWithTheAdvice_carriesNeitherField() {
        var requestId = deRequest(Status.Verified);

        answer(requestId, COMPANY, "verify", REASON).statusCode(204);

        var event = decisionActivity(requestId);
        assertThat(event.get("kind")).isEqualTo("decision-verified");
        assertThat(event.get("overrideReason")).isNull();
        assertThat(event.get("overriddenCheckIds")).isNull();
    }

    /// An answer audited before overrides were recorded carries neither payload field.
    @Test
    void activity_ofALegacyDecisionAnswerRow_carriesNeitherField() {
        var requestId = nlRequest();
        QuarkusTransaction.requiringNew()
                .run(() -> auditRecorder.record(AttributeTransitions.DECISION_AUDIT_ENTITY_TYPE, requestId.toString(),
                        Action.Modified, ADMIN_SUB,
                        null,
                        Map.of("decisionId", SIGNING, "from", Status.Pending.name(), "to", Status.Verified.name())));

        var event = decisionActivity(requestId);
        assertThat(event.get("kind")).isEqualTo("decision-verified");
        assertThat(event.get("reason")).isEqualTo(SIGNING);
        assertThat(event.get("overrideReason")).isNull();
        assertThat(event.get("overriddenCheckIds")).isNull();
    }

    private UUID nlRequest() {
        return fixtures.aRequest().withoutSigningAuthority().in(OnboardingRequest.Status.NeedsReview).id;
    }

    /// A DE request whose EUID carries `euidStatus`: `Verified` leaves every company check good, `Pending` fails
    /// `identifier.euid.verified` alone.
    private UUID deRequest(Status euidStatus) {
        return fixtures.aRequest().withoutSigningAuthority().country("DE")
                .identifier(SCHEME_EUID, "DE-" + UUID.randomUUID(), euidStatus)
                .in(OnboardingRequest.Status.NeedsReview).id;
    }

    private static ValidatableResponse answer(
            UUID requestId,
            String decisionId,
            String action,
            @Nullable String reason) {
        var request = given();
        if (reason != null) {
            request = request.contentType(ContentType.JSON).body(Map.of("reason", reason));
        }
        return request.when().post(PATH + "/" + requestId + "/decisions/" + decisionId + "/" + action).then();
    }

    /// The decision's advice as the evaluation endpoint publishes it, or null for a decision with nothing to
    /// advise from.
    private static @Nullable String advice(UUID requestId, String decisionId) {
        return decisionField(requestId, decisionId, "suggestedRollup");
    }

    private static @Nullable String answerOf(UUID requestId, String decisionId) {
        return decisionField(requestId, decisionId, "validationStatus");
    }

    private static @Nullable String decisionField(UUID requestId, String decisionId, String field) {
        var body = given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200).extract().body()
                .jsonPath();
        var ids = body.getList("attributeRequirements.id", String.class);
        int index = ids.indexOf(decisionId);
        assertThat(index).as("the evaluation declares decision %s", decisionId).isNotNegative();
        return body.getString("attributeRequirements[" + index + "]." + field);
    }

    /// The ids of the decision's backing checks that are not good, in the decision's own order.
    private static List<String> notGoodCheckIds(UUID requestId, String decisionId) {
        var body = given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200).extract().body()
                .jsonPath();
        int index = body.getList("attributeRequirements.id", String.class).indexOf(decisionId);
        List<Map<String, Object>> checks = body.getList("attributeRequirements[" + index + "].checks");
        return checks.stream().filter(check -> !isGood(String.valueOf(check.get("outcome"))))
                .map(check -> (String) check.get("checkId")).toList();
    }

    private static boolean isGood(String outcome) {
        return CheckOutcome.valueOf(outcome).isGood();
    }

    /// The request's one decision event, as GET /activity publishes it.
    private static Map<String, Object> decisionActivity(UUID requestId) {
        List<Map<String, Object>> feed = given().when().get(PATH + "/" + requestId + "/activity").then()
                .statusCode(200).extract().body().jsonPath().getList("$");
        var decisionEvents = feed.stream().filter(event -> String.valueOf(event.get("kind")).startsWith("decision-"))
                .toList();
        assertThat(decisionEvents).as("decision events on the feed").hasSize(1);
        return decisionEvents.getFirst();
    }

    private List<AuditEntryResp> decisionAudit(UUID requestId) {
        return auditRecords.listForEntity(AttributeTransitions.DECISION_AUDIT_ENTITY_TYPE, requestId.toString());
    }

    private static JsonNode payloadOf(AuditEntryResp entry) {
        return Objects.requireNonNull(entry.payload(), "a decision answer always records a payload");
    }

    private static List<String> textsOf(AuditEntryResp entry, String field) {
        var node = payloadOf(entry).get(field);
        assertThat(node).as("payload field %s", field).isNotNull();
        var texts = new java.util.ArrayList<String>();
        node.forEach(element -> texts.add(element.asText()));
        return texts;
    }
}
