package org.bdinetwork.asr.onboarding;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeLifecycleAction;
import org.bdinetwork.asr.attribute.AttributeWithEvidence.Status;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.NameResolution;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.dto.OnboardingActivityResp;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.entry;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.ValidatableResponse;

/// The admin's answer to an acceptance decision is the decision attribute's own validation status: durable, revisable,
/// visible on the evaluation read, and recorded on the activity trail. Every assertion here is "a real row written and
/// read back", so only a round trip through Postgres proves it: the write goes over HTTP and the read runs in a
/// transaction of its own, once the write's transaction has committed.
///
/// The admin identity is spelled as a UUID so the recorded actor is that literal rather than a value the test would have
/// to derive the same way [org.bdinetwork.asr.common.RequestorActor] does.
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "8f1a0b2c-3d4e-5f60-8712-93a4b5c6d7e8", roles = Roles.ASSOCIATION_ADMIN)
class DecisionAnswerIT {

    private static final String PATH = "/v1/onboarding-requests";

    private static final UUID ADMIN_SUB = UUID.fromString("8f1a0b2c-3d4e-5f60-8712-93a4b5c6d7e8");

    /// Two of the four decisions the NL evaluator declares, which the default fixture request is judged by.
    private static final String SIGNING = "terms-and-conditions-accepted";

    private static final String COMPANY = "valid-registered-company";

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    @Inject
    AttributeTransitions attributes;

    @Inject
    OnboardingFixtures fixtures;

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    void verifyDecision_survivesAReload() {
        var requestId = seed().id;

        answer(requestId, SIGNING, "verify");

        assertThat(answered(requestId)).containsOnly(entry(SIGNING, Status.Verified));
    }

    @Test
    void rejectDecision_survivesAReload() {
        var requestId = seed().id;

        answer(requestId, SIGNING, "reject");

        assertThat(answered(requestId)).containsOnly(entry(SIGNING, Status.Rejected));
    }

    @Test
    void answeringOneDecision_leavesTheOthersUnanswered() {
        var requestId = seed().id;

        answer(requestId, SIGNING, "verify");
        answer(requestId, COMPANY, "reject");

        assertThat(answered(requestId)).containsOnly(entry(SIGNING, Status.Verified),
                entry(COMPANY, Status.Rejected));
    }

    /// The admin may change her mind: a second answer overwrites the first on the same row rather than being refused
    /// (COMP-896). The read-back proves the row was overwritten, not appended to — `findAnswer` would fail outright on a
    /// second live row.
    @Test
    void reAnsweringADecision_replacesTheAnswerStanding() {
        var requestId = seed().id;
        answer(requestId, SIGNING, "verify");

        answer(requestId, SIGNING, "reject");

        assertThat(answered(requestId)).containsOnly(entry(SIGNING, Status.Rejected));
    }

    /// And back again, so the revision is not a one-off relaxation of the old one-way rule in one direction only.
    @Test
    void reAnsweringADecision_canBeChangedBackAgain() {
        var requestId = seed().id;
        answer(requestId, SIGNING, "reject");

        answer(requestId, SIGNING, "verify");
        answer(requestId, SIGNING, "reject");
        answer(requestId, SIGNING, "verify");

        assertThat(answered(requestId)).containsOnly(entry(SIGNING, Status.Verified));
    }

    /// Re-affirming the answer already standing is accepted and changes nothing — a double click is not an error, and
    /// not a revision either.
    @Test
    void reAffirmingTheSameAnswer_isAcceptedAndChangesNothing() {
        var requestId = seed().id;
        answer(requestId, SIGNING, "verify");

        answer(requestId, SIGNING, "verify");

        assertThat(answered(requestId)).containsOnly(entry(SIGNING, Status.Verified));
    }

    /// Only one live row per decision survives a revision, whatever the answers were: the partial unique index
    /// `uq_onboarding_decision_attribute_live` says so, and this reads the table to prove the writer honours it rather
    /// than trusting the seam's own map, which would collapse duplicates on the way out.
    @Test
    void reAnsweringADecision_leavesExactlyOneLiveRow() {
        var requestId = seed().id;

        answer(requestId, SIGNING, "verify");
        answer(requestId, SIGNING, "reject");
        answer(requestId, SIGNING, "verify");

        assertThat(fixtures.countLiveDecisionAttributes(requestId, SIGNING)).isEqualTo(1);
    }

    /// A request that reached review without its decision rows gets the row on the first answer.
    @Test
    void answering_aRequestInReviewWithoutDecisionRows_createsExactlyOneLiveRow() {
        var requestId = fixtures.aRequest().withoutSigningAuthority().withoutDecisionRows()
                .in(OnboardingRequest.Status.NeedsReview).id;
        assertThat(fixtures.countLiveDecisionAttributes(requestId, COMPANY)).as("no row before the answer").isZero();

        answer(requestId, COMPANY, "reject");

        assertThat(fixtures.countLiveDecisionAttributes(requestId, COMPANY)).isEqualTo(1);
        assertThat(answered(requestId)).containsOnly(entry(COMPANY, Status.Rejected));
    }

    /// An answer is only meaningful against a decision the request's own evaluator declares: an unrecognised id would
    /// otherwise persist an answer to a question nobody asked, invisible on every read.
    @Test
    void answering_decisionTheEvaluatorDoesNotDeclare_isNotFound() {
        var requestId = seed().id;

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + requestId + "/decisions/no-such-decision/verify").then().statusCode(404);
    }

    @Test
    void answering_unknownRequest_isNotFound() {
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/decisions/" + SIGNING + "/verify").then()
                .statusCode(404);
    }

    // --- the evaluation read: where an answer becomes visible to the review panel ---

    @Test
    void evaluationRead_carriesTheAnswerOnItsOwnDecisionAndLeavesTheOthersPending() {
        var requestId = seed().id;

        answer(requestId, SIGNING, "reject");

        assertThat(statusOnTheWire(requestId, SIGNING)).isEqualTo(Status.Rejected.name());
        assertThat(statusOnTheWire(requestId, COMPANY)).isEqualTo(Status.Pending.name());
    }

    /// An answer is the reviewing admin's working judgement about the applicant, not a decision communicated to them,
    /// so the owning requestor's read of their own evaluation withholds it — the same withholding `byId` already applies
    /// to the admin's flag trio. The owner still gets the whole checklist; only the status is absent.
    @Test
    @TestSecurity(user = "answer-hidden-owner", roles = Roles.REQUESTOR)
    void evaluationRead_asRequestorOwner_withholdsTheAdminsAnswer() {
        var requestId = seedOwnedBy("answer-hidden-owner");

        attributes.transitionDecision(requestId, SIGNING, AttributeLifecycleAction.reject, null, new Actor(ADMIN_SUB));

        assertThat(statusOnTheWire(requestId, SIGNING)).isNull();
    }

    /// The same fixture read by an admin, so the withholding assertion above cannot pass for the wrong reason: without
    /// this, an answer that was never stored would read as coverage.
    @Test
    void evaluationRead_asAdmin_carriesTheAnswerTheOwnerIsDenied() {
        var requestId = seedOwnedBy("answer-hidden-owner");

        attributes.transitionDecision(requestId, SIGNING, AttributeLifecycleAction.reject, null, new Actor(ADMIN_SUB));

        assertThat(statusOnTheWire(requestId, SIGNING)).isEqualTo(Status.Rejected.name());
    }

    /// Seeds a reviewable request owned by the `sub` the shell derives for `principalName`, so a test method running as
    /// that principal reads it as its owner.
    private UUID seedOwnedBy(String principalName) {
        return fixtures.aRequest().withoutSigningAuthority()
                .ownedBy(UUID.nameUUIDFromBytes(principalName.getBytes(StandardCharsets.UTF_8)))
                .in(OnboardingRequest.Status.NeedsReview).id;
    }

    // --- the activity trail: one row per answer, attributed to the acting admin ---

    @Test
    void activityTrail_showsEachAnswerWithTheActingAdmin() {
        var requestId = seed().id;

        answer(requestId, SIGNING, "verify");
        answer(requestId, COMPANY, "reject");

        var events = activityOfKindPrefix(requestId, "decision-");
        // In any order: the two writes land within the same instant often enough that the feed's newest-first sort has
        // nothing to separate them by, and this test is about which acts were recorded, not their tie-break.
        assertThat(events).extracting(OnboardingActivityResp::kind).containsExactlyInAnyOrder("decision-verified",
                "decision-rejected");
        assertThat(events).allSatisfy(event -> {
            assertThat(event.actor()).isEqualTo(ADMIN_SUB);
            assertThat(event.actorName()).isNull(); // no user in KC: never the bare sub
            assertThat(event.actorResolution()).isEqualTo(NameResolution.FormerUser);
        });
        assertThat(events).extracting(OnboardingActivityResp::reason).containsExactlyInAnyOrder(SIGNING, COMPANY);
    }

    /// The table keeps no answer history, so the trail has to: a change of mind is a second entry there, naming where
    /// the answer landed.
    @Test
    void activityTrail_aChangedAnswer_recordsTheRevisionToo() {
        var requestId = seed().id;

        answer(requestId, SIGNING, "verify");
        answer(requestId, SIGNING, "reject");

        assertThat(activityOfKindPrefix(requestId, "decision-")).extracting(OnboardingActivityResp::kind)
                .containsExactlyInAnyOrder("decision-verified", "decision-rejected");
    }

    /// Re-affirming the answer standing changes nothing, so it is not a revision and leaves no second row on the trail.
    @Test
    void activityTrail_aReAffirmedAnswer_recordsNothingFurther() {
        var requestId = seed().id;

        answer(requestId, SIGNING, "verify");
        answer(requestId, SIGNING, "verify");

        assertThat(activityOfKindPrefix(requestId, "decision-")).hasSize(1);
    }

    // --- the identifier's own lifecycle is untouched by a decision answer ---

    /// The one-way invariant COMP-795 ruled the identifier keeps: a second verify is a 409, and answering the request's
    /// decisions neither softens it nor moves the identifier's own validation status.
    @Test
    void identifierVerify_staysOneWay_andIsUnmovedByDecisionAnswers() {
        var request = seedWithPendingIdentifier();
        var identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        identifierVerdict(request.id, identifierId, "verify").statusCode(204);

        answer(request.id, SIGNING, "reject");

        identifierVerdict(request.id, identifierId, "verify").statusCode(409);
        identifierVerdict(request.id, identifierId, "reject").statusCode(409);
        assertThat(fixtures.reloadIdentifier(identifierId).validationStatus).isEqualTo(Status.Verified);
    }

    private static String identifierPath(UUID requestId, UUID identifierId) {
        return PATH + "/" + requestId + "/identifiers/" + identifierId;
    }

    /// The validation status the evaluation endpoint publishes for one decision right now — read over HTTP, so it is
    /// the value the admin's screen would render.
    private static @Nullable String statusOnTheWire(UUID requestId, String decisionId) {
        var body = given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200).extract().body()
                .jsonPath();
        var ids = body.getList("attributeRequirements.id", String.class);
        var statuses = body.getList("attributeRequirements.validationStatus", String.class);
        int index = ids.indexOf(decisionId);
        assertThat(index).as("the evaluation declares decision %s", decisionId).isNotNegative();
        return statuses.get(index);
    }

    private static List<OnboardingActivityResp> activityOfKindPrefix(UUID requestId, String prefix) {
        return given().when().get(PATH + "/" + requestId + "/activity").then().statusCode(200).extract().body()
                .jsonPath().getList(".", OnboardingActivityResp.class).stream()
                .filter(event -> event.kind().startsWith(prefix)).toList();
    }

    /// The request's decisions that carry an answer: every declared decision holds a row from submit on, so an
    /// unanswered one reads as `Pending` and is left out here.
    private Map<String, Status> answered(UUID requestId) {
        return attributes.decisionAnswers(requestId).entrySet().stream()
                .filter(answer -> answer.getValue() != Status.Pending)
                .collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
    }

    /// Answers over HTTP. Every answer carries a reason, as the endpoint requires.
    private static void answer(UUID requestId, String decisionId, String action) {
        given().contentType(ContentType.JSON).body(Map.of("reason", "Checked by hand")).when()
                .post(PATH + "/" + requestId + "/decisions/" + decisionId + "/" + action).then().statusCode(204);
    }

    private static ValidatableResponse identifierVerdict(UUID requestId, UUID identifierId, String action) {
        return given().contentType(ContentType.JSON).body(Map.of("reason", "Checked by hand")).when()
                .post(identifierPath(requestId, identifierId) + "/" + action).then();
    }

    private OnboardingRequest seed() {
        return fixtures.aRequest().withoutSigningAuthority().in(OnboardingRequest.Status.NeedsReview);
    }

    private OnboardingRequest seedWithPendingIdentifier() {
        return fixtures.aRequest().withoutSigningAuthority()
                .identifier(SCHEME_0106, OnboardingFixtures.uniqueKvkNumber(), Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview);
    }
}
