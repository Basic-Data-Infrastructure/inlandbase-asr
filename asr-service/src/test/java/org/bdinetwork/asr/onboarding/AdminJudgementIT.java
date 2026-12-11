package org.bdinetwork.asr.onboarding;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Response;

import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.dto.RecordJudgementReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.checks.TermsSignatoryAuthorizedCheck;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.ValidatableResponse;

/// The admin-judgement mechanism, proven as a real row persisted and read back: the write goes over HTTP and every read
/// runs in a transaction of its own, once the write's transaction has committed.
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "8f1a0b2c-3d4e-5f60-8712-93a4b5c6d7e8", roles = Roles.ASSOCIATION_ADMIN)
class AdminJudgementIT {

    private static final String PATH = "/v1/onboarding-requests";

    private static final UUID ADMIN_SUB = UUID.fromString("8f1a0b2c-3d4e-5f60-8712-93a4b5c6d7e8");

    private static final String ADMIN_NAME = "Anneke Admin";

    /// The applicant who owns the request in the requestor-audience read.
    private static final String OWNER = "2b7c4d1e-6f80-4a9b-9c0d-1e2f3a4b5c6d";

    private static final String REGISTER_MANUAL_JUDGEMENT = "register.manual-judgement";

    private static final String SIGNATORY_CHECK = TermsSignatoryAuthorizedCheck.CHECK_ID;

    private static final String SIGNATORY_CHECK_EVIDENCE = "attributeRequirements.find { it.id == 'terms-and-conditions-accepted' }.checks"
            + ".find { it.checkId == '" + SIGNATORY_CHECK + "' }.evidence.evidenceId";

    /// A declared acceptance decision id on all three country evaluators — and so a legal check id too, since a check
    /// id is an arbitrary string.
    private static final String COLLIDING_CHECK_ID = "terms-and-conditions-accepted";

    /// A check id this ticket does not wire up to a judgement — proving the write path is keyed by check id too.
    private static final String OTHER_CHECK_ID = "some.other-check";

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    OnboardingJudgements judgements;

    @Inject
    FakeIdentityResolver identities;

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
        identities.set(ADMIN_SUB, ADMIN_NAME);
    }

    @AfterEach
    void forgetNames() {
        identities.clear();
    }

    /// Reopening the evidence modal on a reloaded request reads the judgement off the admin read of that request,
    /// matched by the evidence id the judged check declares. So that read has to carry the judgement's own evidence row,
    /// with the judge named, when it was recorded and why.
    @Test
    void adminRead_afterJudgingTheSignatoryCheck_carriesTheJudgementEvidenceTheCheckReferences() {
        var requestId = seedWithMandate();

        var evidenceId = judge(requestId, SIGNATORY_CHECK, "Approved", "The mandate names the signatory.", null)
                .statusCode(200).extract().body().jsonPath().getString("evidenceId");

        List<String> referenced = given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200)
                .extract().jsonPath().getList(SIGNATORY_CHECK_EVIDENCE, String.class);
        assertThat(referenced).as("the evidence the judged check declares").contains(evidenceId);

        var read = given().when().get(PATH + "/" + requestId).then().statusCode(200).extract().jsonPath();
        Map<String, Object> row = read.getMap("judgements.find { it.id == '" + evidenceId + "' }");
        assertThat(row).as("the judgement's evidence row in the admin read").isNotNull();
        assertThat(row).containsEntry("type", EvidenceTypes.ADMIN_JUDGEMENT).containsEntry("validationStatus",
                "Approved");
        assertThat(read.getString("judgements.find { it.id == '" + evidenceId + "' }.details.judgedBy.name"))
                .isEqualTo(ADMIN_NAME);
        assertThat(read.getString("judgements.find { it.id == '" + evidenceId + "' }.details.rationale"))
                .isEqualTo("The mandate names the signatory.");
        assertThat(read.getString("judgements.find { it.id == '" + evidenceId + "' }.details.judgedAt")).isNotBlank();
    }

    /// The owning applicant reads the same request without learning which administrator judged it: judge names are for
    /// administrators only.
    @Test
    @TestSecurity(user = OWNER, roles = Roles.REQUESTOR)
    void requestorRead_afterAJudgement_namesNoAdministrator() {
        var requestId = seedWithMandate(UUID.fromString(OWNER));
        judgements.recordJudgement(requestId, SIGNATORY_CHECK, new Actor(ADMIN_SUB),
                new RecordJudgementReq(Verdict.Approved, "The mandate names the signatory.", null));

        var body = given().when().get(PATH + "/" + requestId).then().statusCode(200).extract().asString();

        assertThat(body).doesNotContain("judgedBy").doesNotContain(ADMIN_NAME);
    }

    @Test
    void recordJudgement_approved_persistsEvidenceWithByAdminSourceAndActingPrincipal() {
        var requestId = seed().id;

        var evidenceId = judge(requestId, REGISTER_MANUAL_JUDGEMENT, "Approved", "Verified by phone.", null)
                .statusCode(200).extract().body().jsonPath().getUUID("evidenceId");

        var evidence = fixtures.reloadEvidence(evidenceId);
        assertThat(evidence.type).isEqualTo(EvidenceTypes.ADMIN_JUDGEMENT);
        assertThat(evidence.source).isEqualTo(Evidence.Source.ByAdmin);
        assertThat(evidence.validationStatus).isEqualTo(Evidence.Status.Approved);
        assertThat(evidence.createdBy).isEqualTo(ADMIN_SUB);
        assertThat(evidence.reason).isEqualTo("Verified by phone.");
    }

    @Test
    void recordJudgement_rejected_persistsEvidenceWithRejectedStatus() {
        var requestId = seed().id;

        var evidenceId = judge(requestId, REGISTER_MANUAL_JUDGEMENT, "Rejected", "Registration could not be found.",
                null).statusCode(200).extract().body().jsonPath().getUUID("evidenceId");

        assertThat(fixtures.reloadEvidence(evidenceId).validationStatus).isEqualTo(Evidence.Status.Rejected);
    }

    @Test
    void recordJudgement_blankRationale_isBadRequest_approved() {
        var requestId = seed().id;

        var response = judge(requestId, REGISTER_MANUAL_JUDGEMENT, "Approved", " ", null);

        assertThat(response.extract().statusCode()).isEqualTo(400);
    }

    @Test
    void recordJudgement_blankRationale_isBadRequest_rejected() {
        var requestId = seed().id;

        var response = judge(requestId, REGISTER_MANUAL_JUDGEMENT, "Rejected", " ", null);

        assertThat(response.extract().statusCode()).isEqualTo(400);
    }

    /// The seam itself refuses a blank rationale, not merely the `@Valid`/`@NotBlank` REST boundary above — an
    /// in-process caller cannot bypass the invariant by constructing the request object directly. Asserted before any
    /// row is created: the guard must run ahead of the lazy attribute insert, not merely ahead of the evidence write.
    @Test
    void recordJudgement_inProcessWithEmptyRationale_isRefusedBeforeAnyRowIsCreated() {
        var requestId = seed().id;

        assertThatThrownBy(() -> judgements.recordJudgement(requestId, REGISTER_MANUAL_JUDGEMENT, new Actor(ADMIN_SUB),
                new RecordJudgementReq(Verdict.Approved, "", null)))
                .isInstanceOf(WebApplicationException.class)
                .satisfies(thrown -> assertThat(((WebApplicationException) thrown).getResponse().getStatus())
                        .isEqualTo(Response.Status.BAD_REQUEST.getStatusCode()));

        assertThat(judgementEvidenceCount(requestId)).isZero();
        assertThat(fixtures.countLiveJudgementAttributes(requestId, REGISTER_MANUAL_JUDGEMENT)).isZero();
    }

    /// The same, for a rationale that is merely whitespace — `isBlank()`, not `isEmpty()`, is what the guard must use.
    @Test
    void recordJudgement_inProcessWithBlankRationale_isRefusedBeforeAnyRowIsCreated() {
        var requestId = seed().id;

        assertThatThrownBy(() -> judgements.recordJudgement(requestId, REGISTER_MANUAL_JUDGEMENT, new Actor(ADMIN_SUB),
                new RecordJudgementReq(Verdict.Approved, "   ", null)))
                .isInstanceOf(WebApplicationException.class)
                .satisfies(thrown -> assertThat(((WebApplicationException) thrown).getResponse().getStatus())
                        .isEqualTo(Response.Status.BAD_REQUEST.getStatusCode()));

        assertThat(judgementEvidenceCount(requestId)).isZero();
        assertThat(fixtures.countLiveJudgementAttributes(requestId, REGISTER_MANUAL_JUDGEMENT)).isZero();
    }

    /// At most one live judgement exists per check per request: a second attempt without expiring the first is refused
    /// with 409 rather than silently appended.
    @Test
    void recordJudgement_aSecondLiveJudgement_isRefusedWithConflict() {
        var requestId = seed().id;
        judge(requestId, REGISTER_MANUAL_JUDGEMENT, "Approved", "First pass.", null).statusCode(200);

        var second = judge(requestId, REGISTER_MANUAL_JUDGEMENT, "Rejected", "Second pass.", null);

        assertThat(second.extract().statusCode()).isEqualTo(409);
    }

    /// Expiring the standing judgement's evidence and recording a new one leaves the superseded one readable, and lets
    /// a new judgement land. Uses the judgement-specific expire endpoint, not the generic evidence-lifecycle one: that
    /// one only accepts an Approved evidence.
    @Test
    void recordJudgement_afterExpiringThePrevious_recordsANewOneAndKeepsTheOldOneReadable() {
        var requestId = seed().id;
        var firstEvidenceId = judge(requestId, REGISTER_MANUAL_JUDGEMENT, "Approved", "First pass.", null)
                .statusCode(200).extract().body().jsonPath().getUUID("evidenceId");

        expireJudgement(requestId, REGISTER_MANUAL_JUDGEMENT).statusCode(204);

        var secondEvidenceId = judge(requestId, REGISTER_MANUAL_JUDGEMENT, "Rejected", "Second pass.", null)
                .statusCode(200).extract().body().jsonPath().getUUID("evidenceId");

        assertThat(fixtures.reloadEvidence(firstEvidenceId).validationStatus).isEqualTo(Evidence.Status.Expired);
        assertThat(fixtures.reloadEvidence(firstEvidenceId).reason).isEqualTo("First pass.");
        assertThat(fixtures.reloadEvidence(secondEvidenceId).validationStatus).isEqualTo(Evidence.Status.Rejected);
    }

    /// The same, starting from a REJECTED standing judgement: the generic evidence-lifecycle `expire` action has no
    /// edge from Rejected, so this is the case the dedicated verb exists for. Without it, this admin would be stuck:
    /// unable to expire a rejected verdict and therefore unable to ever record a replacement.
    @Test
    void recordJudgement_afterExpiringARejectedJudgement_recordsANewOneAndKeepsTheOldOneReadable() {
        var requestId = seed().id;
        var firstEvidenceId = judge(requestId, REGISTER_MANUAL_JUDGEMENT, "Rejected", "Could not verify.", null)
                .statusCode(200).extract().body().jsonPath().getUUID("evidenceId");

        expireJudgement(requestId, REGISTER_MANUAL_JUDGEMENT).statusCode(204);

        var secondEvidenceId = judge(requestId, REGISTER_MANUAL_JUDGEMENT, "Approved", "Verified on retry.", null)
                .statusCode(200).extract().body().jsonPath().getUUID("evidenceId");

        assertThat(fixtures.reloadEvidence(firstEvidenceId).validationStatus).isEqualTo(Evidence.Status.Expired);
        assertThat(fixtures.reloadEvidence(firstEvidenceId).reason).isEqualTo("Could not verify.");
        assertThat(fixtures.reloadEvidence(secondEvidenceId).validationStatus).isEqualTo(Evidence.Status.Approved);
    }

    /// A negative control: expiring a check with no live judgement is a 404, not a silent no-op.
    @Test
    void expireJudgement_withNoLiveJudgement_isNotFound() {
        var requestId = seed().id;

        var response = expireJudgement(requestId, REGISTER_MANUAL_JUDGEMENT);

        assertThat(response.extract().statusCode()).isEqualTo(404);
    }

    /// Where the admin examined an artefact, the judgement records which one.
    @Test
    void recordJudgement_withExaminedArtefact_persistsIt() {
        var requestId = seed().id;
        var artefactId = fixtures.recordArtefactEvidence(requestId);

        var evidenceId = judge(requestId, REGISTER_MANUAL_JUDGEMENT, "Approved", "Matched the register extract.",
                artefactId).statusCode(200).extract().body().jsonPath().getUUID("evidenceId");

        assertThat(fixtures.reloadEvidence(evidenceId).examinedEvidenceId).isEqualTo(artefactId);
    }

    /// A judgement with no examined artefact is equally valid.
    @Test
    void recordJudgement_withNoExaminedArtefact_persistsNull() {
        var requestId = seed().id;

        var evidenceId = judge(requestId, REGISTER_MANUAL_JUDGEMENT, "Approved", "Vetted manually.", null)
                .statusCode(200).extract().body().jsonPath().getUUID("evidenceId");

        assertThat(fixtures.reloadEvidence(evidenceId).examinedEvidenceId).isNull();
    }

    /// A judgement recorded for a check this ticket does not wire up lands and reads back untouched by the register
    /// check — the mechanism is keyed by check id, not special-cased.
    @Test
    void recordJudgement_forAnotherCheckId_landsIndependently() {
        var requestId = seed().id;

        judge(requestId, OTHER_CHECK_ID, "Approved", "Not the register check.", null).statusCode(200);

        assertThat(statusOnTheWire(requestId, REGISTER_MANUAL_JUDGEMENT)).isEqualTo("AWAITING_JUDGEMENT");
    }

    /// The examined artefact has to be evidence of THIS request. A reference to another request's evidence would record
    /// an audit trail claiming the admin read something they could not have been shown here.
    @Test
    void recordJudgement_withExaminedArtefactFromAnotherRequest_isBadRequest() {
        var requestId = seed().id;
        var otherRequestId = seed().id;
        var foreignArtefactId = fixtures.recordArtefactEvidence(otherRequestId);

        judge(requestId, REGISTER_MANUAL_JUDGEMENT, "Approved", "Matched something else entirely.", foreignArtefactId)
                .statusCode(400);

        assertThat(judgementEvidenceCount(requestId)).isZero();
    }

    /// An examined-artefact id naming nothing at all is refused the same way.
    @Test
    void recordJudgement_withUnknownExaminedArtefact_isBadRequest() {
        var requestId = seed().id;

        judge(requestId, REGISTER_MANUAL_JUDGEMENT, "Approved", "Read a phantom.", UUID.randomUUID()).statusCode(400);

        assertThat(judgementEvidenceCount(requestId)).isZero();
    }

    /// A judgement is reached through its own verb, never through the generic evidence lifecycle endpoints. Those
    /// resolve evidence on the request's identifiers and on its decision attributes, but the decision attributes they
    /// search exclude the judgement attributes (`OnboardingRequest.decisionAttributesUnderEvidenceVerdicts`), so a
    /// judgement's id is simply not found there.
    @Test
    void evidenceLifecycleEndpoints_cannotReachAJudgement() {
        var requestId = seed().id;
        var judgementId = judge(requestId, REGISTER_MANUAL_JUDGEMENT, "Approved", "Verified by phone.", null)
                .statusCode(200).extract().body().jsonPath().getUUID("evidenceId");

        for (var verb : new String[] { "approve", "reject", "expire" }) {
            given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                    .post(PATH + "/" + requestId + "/evidence/" + judgementId + "/" + verb).then()
                    .statusCode(404);
        }

        assertThat(fixtures.reloadEvidence(judgementId).validationStatus).isEqualTo(Evidence.Status.Approved);
    }

    /// A check id is an arbitrary string, so it can equal a declared decision id — `terms-and-conditions-accepted` is
    /// one on all three country evaluators, and the seed's signed-terms row is that decision's answer row. The judgement
    /// attribute row and the answer row then share `(onboarding_request_id, type)`, and only `is_judgement` tells them
    /// apart, which is why the live-attribute index is split on it. Without the split the judgement insert collides with
    /// the answer row and the admin gets a 500.
    @Test
    void recordJudgement_forACheckIdThatEqualsADeclaredDecisionId_isRecordedAlongsideTheAnswer() {
        var requestId = seed().id;
        assertThat(fixtures.countLiveDecisionAttributes(requestId, COLLIDING_CHECK_ID)).as("the answer row")
                .isEqualTo(1);

        judge(requestId, COLLIDING_CHECK_ID, "Approved", "Judged a check named like a decision.", null)
                .statusCode(200);

        assertThat(fixtures.countLiveDecisionAttributes(requestId, COLLIDING_CHECK_ID)).isEqualTo(1);
        assertThat(fixtures.countJudgementEvidence(requestId, COLLIDING_CHECK_ID)).isEqualTo(1);
    }

    private long judgementEvidenceCount(UUID requestId) {
        return fixtures.countJudgementEvidence(requestId, REGISTER_MANUAL_JUDGEMENT);
    }

    private ValidatableResponse judge(
            UUID requestId,
            String checkId,
            String verdict,
            String rationale,
            @Nullable UUID examinedEvidenceId) {
        var body = new HashMap<String, Object>();
        body.put("verdict", verdict);
        body.put("rationale", rationale);
        if (examinedEvidenceId != null) {
            body.put("examinedEvidenceId", examinedEvidenceId.toString());
        }
        return given().contentType("application/json").body(body).when()
                .post(PATH + "/" + requestId + "/checks/" + checkId + "/judgement").then();
    }

    private ValidatableResponse expireJudgement(UUID requestId, String checkId) {
        return given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + requestId + "/checks/" + checkId + "/judgement/expire").then();
    }

    private String statusOnTheWire(UUID requestId, String checkId) {
        var body = given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200).extract().body()
                .jsonPath();
        var ids = body.getList("checks.checkId", String.class);
        var outcomes = body.getList("checks.outcome", String.class);
        int index = ids.indexOf(checkId);
        assertThat(index).as("the evaluation declares check %s", checkId).isNotNegative();
        return outcomes.get(index);
    }

    private UUID seedWithMandate() {
        return seedWithMandate(UUID.randomUUID());
    }

    /// A Dutch request under review whose signing authority awaits the administrator: no judgement yet, and an uploaded
    /// mandate on its identifier — the shape the signatory check is judged on.
    private UUID seedWithMandate(UUID owner) {
        var requestId = fixtures.aRequest().ownedBy(owner).withoutSigningAuthority()
                .in(OnboardingRequest.Status.NeedsReview).id;
        fixtures.recordMandate(requestId);
        return requestId;
    }

    /// `ZZ`: a country no evaluator claims, so the Default floor's `register.manual-judgement` is declared. The default
    /// fixture country (NL) has its own evaluator that does not declare this check at all.
    private OnboardingRequest seed() {
        return fixtures.aRequest().country("ZZ").in(OnboardingRequest.Status.NeedsReview);
    }
}
