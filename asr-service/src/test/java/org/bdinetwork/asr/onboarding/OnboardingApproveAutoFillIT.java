package org.bdinetwork.asr.onboarding;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeLifecycleAction;
import org.bdinetwork.asr.attribute.AttributeWithEvidence.Status;
import org.bdinetwork.asr.audit.AuditRecords;
import org.bdinetwork.asr.audit.dto.AuditEntryResp;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.dto.ApproveOnboardingReq;
import org.bdinetwork.asr.onboarding.dto.CheckOverrideReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.exceptions.ApprovalBlockedException;
import org.bdinetwork.asr.onboarding.exceptions.OverrideReasonRequiredException;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// On Accept, every declared acceptance decision the admin never answered — its row still `Pending` since submit — is
/// filled to `Yes`, attributed to the accepting admin; a decision already answered, Yes or No, is left exactly as it
/// stood. Proven for all three countries, off each evaluator's own declared decisions rather than a hardcoded count, and
/// proven over the real approve path since only that (and not a direct call into the decision-answer store) exercises
/// the actual rule.
///
/// @apiNote The identifier's own manual lock (`AttributeLifecycle`) is a different store entirely
///          ([org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier#validationStatus]) from the one this fill writes
///          ([org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute]), so the identifier tests here assert
///          that the fill leaves it alone rather than that the fill somehow respects its lock.
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
class OnboardingApproveAutoFillIT {

    private static final String SIGNING = "terms-and-conditions-accepted";

    private static final String COMPANY = "valid-registered-company";

    private static final UUID APPLICANT = UUID.randomUUID();

    private static final SchemeUri SCHEME_NL = new SchemeUri("urn:iso6523:0106");

    private static final SchemeUri SCHEME_BE = new SchemeUri("urn:iso6523:0208");

    private static final SchemeUri SCHEME_DE = new SchemeUri("urn:bdi:legal-id:euid");

    @Inject
    OnboardingTransitions transitions;

    @Inject
    AttributeTransitions attributes;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    AuditRecords auditRecords;

    private final Actor priorAdmin = new Actor(UUID.randomUUID());

    private final Actor acceptingAdmin = new Actor(UUID.randomUUID());

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    void approve_fillsEveryUnansweredDeclaredDecisionToYes_attributedToTheAcceptingAdmin_nl() {
        var requestId = seedNl();
        // Leave every decision unanswered.

        transitions.approve(requestId, acceptingAdmin, OnboardingFixtures.APPROVE_OVERRIDING_SIGNING_AUTHORITY);

        var declared = declaredDecisionIds(requestId);
        assertThat(declared).hasSize(3); // NL: valid-registered-company, contact-person-identity, terms-and-conditions-accepted
        var answers = attributes.decisionAnswers(requestId);
        assertThat(answers.keySet()).containsExactlyInAnyOrderElementsOf(declared);
        assertThat(answers.values()).allSatisfy(status -> assertThat(status).isEqualTo(Status.Verified));
        for (var decisionId : declared) {
            var attribution = fixtures.decisionAnswerAttribution(requestId, decisionId);
            assertThat(attribution.createdBy()).as("the row submit opened").isEqualTo(APPLICANT);
            assertThat(attribution.updatedBy()).isEqualTo(acceptingAdmin.sub());
        }
    }

    @Test
    void approve_leavesAnAlreadyAnsweredYes_unchanged() {
        var requestId = seedNl();
        attributes.transitionDecision(requestId, SIGNING, AttributeLifecycleAction.verify, "Checked by hand",
                priorAdmin);

        transitions.approve(requestId, acceptingAdmin, OnboardingFixtures.APPROVE_OVERRIDING_SIGNING_AUTHORITY);

        assertThat(attributes.decisionAnswers(requestId)).containsEntry(SIGNING, Status.Verified);
        assertThat(fixtures.decisionAnswerAttribution(requestId, SIGNING).updatedBy()).isEqualTo(priorAdmin.sub());
    }

    /// A No answer refuses the accept under CTN's promotion policy (TDR-CORE-0071), and the refused accept
    /// fills nothing.
    @Test
    void approve_overAnAlreadyAnsweredNo_isRefused_andFillsNothing() {
        var requestId = seedNl();
        attributes.transitionDecision(requestId, COMPANY, AttributeLifecycleAction.reject, null, priorAdmin);

        assertThatThrownBy(() -> transitions.approve(requestId, acceptingAdmin,
                OnboardingFixtures.APPROVE_OVERRIDING_SIGNING_AUTHORITY))
                .isInstanceOf(ApprovalBlockedException.class).hasMessageContaining(COMPANY);

        assertThat(attributes.decisionAnswers(requestId)).containsEntry(COMPANY, Status.Rejected);
        assertThat(fixtures.decisionAnswerAttribution(requestId, COMPANY).updatedBy()).isEqualTo(priorAdmin.sub());
        assertThat(attributes.decisionAnswers(requestId)).allSatisfy((decisionId, status) -> assertThat(status)
                .isEqualTo(COMPANY.equals(decisionId) ? Status.Rejected : Status.Pending));
        assertThat(fixtures.reload(requestId).status()).isEqualTo(OnboardingRequest.Status.NeedsReview);
    }

    @Test
    void approve_filledAnswers_surviveAReload() {
        var requestId = seedNl();

        transitions.approve(requestId, acceptingAdmin, OnboardingFixtures.APPROVE_OVERRIDING_SIGNING_AUTHORITY);

        assertThat(statusOnTheWire(requestId, SIGNING)).isEqualTo(Status.Verified.name());
        assertThat(statusOnTheWire(requestId, COMPANY)).isEqualTo(Status.Verified.name());
    }

    @Test
    void approve_fillsEveryUnansweredDeclaredDecision_be() {
        var requestId = seedBe();

        transitions.approve(requestId, acceptingAdmin, OnboardingFixtures.APPROVE_WITH_REASON);

        var declared = declaredDecisionIds(requestId);
        assertThat(declared).hasSize(2); // BE: valid-registered-company, terms-and-conditions-accepted
        assertThat(attributes.decisionAnswers(requestId).keySet()).containsExactlyInAnyOrderElementsOf(declared);
    }

    @Test
    void approve_fillsEveryUnansweredDeclaredDecision_de() {
        var requestId = seedDe();

        transitions.approve(requestId, acceptingAdmin, OnboardingFixtures.APPROVE_WITH_REASON);

        var declared = declaredDecisionIds(requestId);
        assertThat(declared).hasSize(2); // DE: valid-registered-company, terms-and-conditions-accepted
        assertThat(attributes.decisionAnswers(requestId).keySet()).containsExactlyInAnyOrderElementsOf(declared);
    }

    /// The identifier's own one-way manual lock (COMP-795) is a different store from the one this fill writes: the fill
    /// must not attempt a second write there, and must not 409 the accept.
    @Test
    void approve_doesNotTouchTheIdentifiersOwnValidationStatus() {
        var request = fixtures.aRequest().identifier(SCHEME_NL, OnboardingFixtures.uniqueKvkNumber(), Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview);
        var identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/" + request.id + "/identifiers/" + identifierId + "/verify")
                .then().statusCode(204);

        transitions.approve(request.id, acceptingAdmin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(fixtures.reloadIdentifier(identifierId).validationStatus).isEqualTo(Status.Verified);
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/" + request.id + "/identifiers/" + identifierId + "/verify")
                .then().statusCode(409);
    }

    // --- a filled decision advised against is an override, carrying the approve's reason ---

    @Test
    void approve_withoutAReason_overAnUnansweredDecisionAdvisedAgainst_isRefused_andFillsNothing() {
        var requestId = seedNl();
        assertThat(adviceOf(requestId, SIGNING)).isNotEqualTo("GREEN");

        assertThatThrownBy(() -> transitions.approve(requestId, acceptingAdmin, new ApproveOnboardingReq(null,
                List.of(new CheckOverrideReq("terms.signatory-authorized", "Signatory checked by hand")))))
                .isInstanceOf(OverrideReasonRequiredException.class);

        assertThat(fixtures.reload(requestId).status()).isEqualTo(OnboardingRequest.Status.NeedsReview);
        assertThat(attributes.decisionAnswers(requestId).values())
                .allSatisfy(status -> assertThat(status).isEqualTo(Status.Pending));
        assertThat(decisionAudit(requestId)).isEmpty();
    }

    @Test
    void approve_withABlankReason_overAnUnansweredDecisionAdvisedAgainst_isABadRequest() {
        var requestId = seedNl();

        given().contentType(ContentType.JSON).body(Map.of("reason", " ", "overrides",
                List.of(Map.of("checkId", "terms.signatory-authorized", "reason", "Signatory checked by hand"))))
                .when()
                .post("/v1/onboarding-requests/" + requestId + "/approve").then().statusCode(400);

        assertThat(fixtures.reload(requestId).status()).isEqualTo(OnboardingRequest.Status.NeedsReview);
    }

    /// The refusal names every decision the fill would override, not just the first it meets.
    @Test
    void approve_withoutAReason_overTwoUnansweredDecisionsAdvisedAgainst_isOneProblemNamingBoth() {
        var requestId = seedNl();
        assertThat(adviceOf(requestId, SIGNING)).isNotEqualTo("GREEN");
        assertThat(adviceOf(requestId, COMPANY)).isNotEqualTo("GREEN");

        given().contentType(ContentType.JSON).body(Map.of("overrides",
                List.of(Map.of("checkId", "terms.signatory-authorized", "reason", "Signatory checked by hand"))))
                .when().post("/v1/onboarding-requests/" + requestId + "/approve").then().statusCode(400)
                .body("detail", containsString(SIGNING)).body("detail", containsString(COMPANY))
                .body("errors", hasSize(1));

        assertThat(fixtures.reload(requestId).status()).isEqualTo(OnboardingRequest.Status.NeedsReview);
        assertThat(attributes.decisionAnswers(requestId).values())
                .allSatisfy(status -> assertThat(status).isEqualTo(Status.Pending));
        assertThat(decisionAudit(requestId)).isEmpty();
    }

    /// A decision the admin answered herself is not filled, so it needs no approve reason even when advised against.
    @Test
    void approve_withoutAReason_goesThrough_onceEveryDecisionAdvisedAgainstIsAnswered() {
        var requestId = seedNl();
        attributes.transitionDecision(requestId, SIGNING, AttributeLifecycleAction.verify, "Signed in person",
                priorAdmin);
        attributes.transitionDecision(requestId, COMPANY, AttributeLifecycleAction.verify, "Register checked by hand",
                priorAdmin);

        transitions.approve(requestId, acceptingAdmin, new ApproveOnboardingReq(null,
                List.of(new CheckOverrideReq("terms.signatory-authorized", "Signatory checked by hand"))));

        assertThat(fixtures.reload(requestId).status()).isEqualTo(OnboardingRequest.Status.Approved);
    }

    @Test
    void approve_withAReason_auditsEachFilledDecisionAdvisedAgainstAsAnOverride() {
        var requestId = seedNl();
        var signingNotGood = notGoodCheckIds(requestId, SIGNING);

        transitions.approve(requestId, acceptingAdmin, OnboardingFixtures.APPROVE_OVERRIDING_SIGNING_AUTHORITY);

        var signing = auditOf(requestId, SIGNING);
        assertThat(signing.performedBy()).isEqualTo(acceptingAdmin.sub().toString());
        assertThat(payloadOf(signing).get("reason").asText()).isEqualTo(OnboardingFixtures.APPROVE_REASON);
        assertThat(textsOf(signing, "overriddenCheckIds")).isNotEmpty().containsExactlyElementsOf(signingNotGood);
        var noAdvice = auditOf(requestId, "contact-person-identity");
        assertThat(payloadOf(noAdvice).get("reason").isNull()).isTrue();
        assertThat(textsOf(noAdvice, "overriddenCheckIds")).isEmpty();
    }

    @Test
    void approve_filledDecisionAdvisedFor_recordsNoReason() {
        var requestId = seedDe();
        assertThat(adviceOf(requestId, COMPANY)).isEqualTo("GREEN");

        transitions.approve(requestId, acceptingAdmin, OnboardingFixtures.APPROVE_WITH_REASON);

        var company = auditOf(requestId, COMPANY);
        assertThat(payloadOf(company).get("reason").isNull()).isTrue();
        assertThat(textsOf(company, "overriddenCheckIds")).isEmpty();
        assertThat(payloadOf(auditOf(requestId, SIGNING)).get("reason").asText())
                .isEqualTo(OnboardingFixtures.APPROVE_REASON);
    }

    @Test
    void reject_fillsNothing() {
        var requestId = seedNl();

        transitions.reject(requestId, acceptingAdmin, "Deed of incorporation does not name the applicant");

        assertThat(attributes.decisionAnswers(requestId)).isNotEmpty().containsOnlyKeys(declaredDecisionIds(requestId))
                .allSatisfy((decisionId, status) -> assertThat(status).isEqualTo(Status.Pending));
    }

    private UUID seedNl() {
        return fixtures.aRequest().withoutSigningAuthority().ownedBy(APPLICANT)
                .in(OnboardingRequest.Status.NeedsReview).id;
    }

    private UUID seedBe() {
        var kboNumber = "0" + OnboardingFixtures.uniqueKvkNumber();
        return fixtures.aRequest().country("BE").identifier(SCHEME_BE, kboNumber, Status.Verified)
                .in(OnboardingRequest.Status.NeedsReview).id;
    }

    private UUID seedDe() {
        var euid = "DE-" + UUID.randomUUID();
        return fixtures.aRequest().withoutSigningAuthority().country("DE").identifier(SCHEME_DE, euid, Status.Verified)
                .in(OnboardingRequest.Status.NeedsReview).id;
    }

    /// The evaluator's own declared decision ids for `requestId`, read off the live evaluation endpoint rather than
    /// hardcoded, so a per-country count drifting from the evaluator would fail this test rather than silently pass.
    private Set<String> declaredDecisionIds(UUID requestId) {
        return Set.copyOf(given().when().get("/v1/onboarding-requests/" + requestId + "/evaluation").then()
                .statusCode(200).extract().body().jsonPath().getList("attributeRequirements.id", String.class));
    }

    private static @Nullable String adviceOf(UUID requestId, String decisionId) {
        var body = given().when().get("/v1/onboarding-requests/" + requestId + "/evaluation").then().statusCode(200)
                .extract().body().jsonPath();
        int index = body.getList("attributeRequirements.id", String.class).indexOf(decisionId);
        return body.getString("attributeRequirements[" + index + "].suggestedRollup");
    }

    private static List<String> notGoodCheckIds(UUID requestId, String decisionId) {
        var body = given().when().get("/v1/onboarding-requests/" + requestId + "/evaluation").then().statusCode(200)
                .extract().body().jsonPath();
        int index = body.getList("attributeRequirements.id", String.class).indexOf(decisionId);
        List<Map<String, Object>> checks = body.getList("attributeRequirements[" + index + "].checks");
        return checks.stream().filter(check -> !CheckOutcome.valueOf(String.valueOf(check.get("outcome"))).isGood())
                .map(check -> String.valueOf(check.get("checkId"))).toList();
    }

    private List<AuditEntryResp> decisionAudit(UUID requestId) {
        return auditRecords.listForEntity(AttributeTransitions.DECISION_AUDIT_ENTITY_TYPE, requestId.toString());
    }

    private AuditEntryResp auditOf(UUID requestId, String decisionId) {
        return decisionAudit(requestId).stream()
                .filter(entry -> decisionId.equals(payloadOf(entry).get("decisionId").asText())).findFirst()
                .orElseThrow(() -> new AssertionError("no audited answer to " + decisionId));
    }

    private static JsonNode payloadOf(AuditEntryResp entry) {
        return Objects.requireNonNull(entry.payload(), "a decision answer always records a payload");
    }

    private static List<String> textsOf(AuditEntryResp entry, String field) {
        var texts = new ArrayList<String>();
        payloadOf(entry).get(field).forEach(element -> texts.add(element.asText()));
        return texts;
    }

    private static String statusOnTheWire(UUID requestId, String decisionId) {
        var body = given().when().get("/v1/onboarding-requests/" + requestId + "/evaluation").then().statusCode(200)
                .extract().body().jsonPath();
        var ids = body.getList("attributeRequirements.id", String.class);
        var statuses = body.getList("attributeRequirements.validationStatus", String.class);
        return statuses.get(ids.indexOf(decisionId));
    }
}
