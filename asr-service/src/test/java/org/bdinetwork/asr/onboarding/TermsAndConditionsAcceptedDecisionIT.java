package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence.Status;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// Signing the Terms and Conditions and answering the `terms-and-conditions-accepted` decision act on one row: signing
/// creates it with the signature evidence, and every admin answer — revisable in both directions — lands on that same
/// row. Everything goes over HTTP and is read back from Postgres.
///
/// One principal holds both roles, so a single test walks the applicant's signing and the admin's answers; the principal
/// is spelled as a UUID so the request's owner is that literal.
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = TermsAndConditionsAcceptedDecisionIT.PRINCIPAL, roles = { Roles.REQUESTOR,
        Roles.ASSOCIATION_ADMIN })
class TermsAndConditionsAcceptedDecisionIT {

    static final String PRINCIPAL = "5b0c7e1a-2f3d-4c5e-9a6b-7d8e9f0a1b2c";

    private static final String PATH = "/v1/onboarding-requests/{requestId}";

    private static final String DECISION = OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED;

    @Inject
    OnboardingFixtures fixtures;

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
        fixtures.ensureCurrentTerms("en", "tc-accepted-decision-1.0");
    }

    /// The published version would otherwise outlive this class and collide with a later test publishing its own.
    @AfterEach
    void retractTerms() {
        fixtures.retractAllCurrentTerms();
    }

    @Test
    void signing_createsTheDecisionRow_carryingTheSignature() {
        var requestId = signedAndSubmitted();

        assertThat(fixtures.countLiveDecisionAttributes(requestId, DECISION)).isEqualTo(1);
        var row = foldedRow(requestId);
        assertThat(row.status()).isEqualTo(Status.Pending);
        assertThat(row.evidenceTypes()).containsExactly(EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE);
    }

    @Test
    void adminAnswer_landsOnTheSignedRow_andCreatesNoSecondRow() {
        var requestId = signedAndSubmitted();
        var signedRowId = foldedRow(requestId).id();
        var rowsBefore = fixtures.decisionAttributeRowCount(requestId);

        answer(requestId, "reject");

        assertThat(foldedRow(requestId)).extracting(FoldedRow::id, FoldedRow::status).containsExactly(signedRowId,
                Status.Rejected);
        assertThat(fixtures.countLiveDecisionAttributes(requestId, DECISION)).isEqualTo(1);
        assertThat(fixtures.decisionAttributeRowCount(requestId)).isEqualTo(rowsBefore);
    }

    @Test
    void rejectedAnswer_canLaterBeVerified_onTheSameRow() {
        var requestId = signedAndSubmitted();
        var signedRowId = foldedRow(requestId).id();
        answer(requestId, "reject");

        answer(requestId, "verify");

        assertThat(foldedRow(requestId)).extracting(FoldedRow::id, FoldedRow::status).containsExactly(signedRowId,
                Status.Verified);
        assertThat(fixtures.countLiveDecisionAttributes(requestId, DECISION)).isEqualTo(1);
    }

    /// An unsigned NL request the principal owns, signed through the NL edit and then submitted — the applicant's own
    /// two acts, so the decision row is the one signing wrote and submit left in place.
    private UUID signedAndSubmitted() {
        var requestId = fixtures.aRequest().ownedBy(UUID.fromString(PRINCIPAL)).withoutSignedTermsAndConditions()
                .in(OnboardingRequest.Status.Created).id;
        given().contentType(ContentType.JSON)
                .body(Map.of("legalName", "Fixture Probe B.V.", "applicantName", "Fiona Fixture", "street", "Kade",
                        "houseNumber", "5", "postalCode", "1011AB", "city", "Amsterdam", "signedTermsAndConditions",
                        true))
                .when().put("/v1/onboarding/ctn-nl/{requestId}", requestId).then().log().ifValidationFails()
                .statusCode(204);
        given().when().post(PATH + "/submit", requestId).then().log().ifValidationFails().statusCode(204);
        return requestId;
    }

    /// Answers over HTTP, always with a reason, so the answer is accepted whether or not it overrides the advice.
    private static void answer(UUID requestId, String action) {
        given().contentType(ContentType.JSON).body(Map.of("reason", "Checked the signed terms by hand")).when()
                .post(PATH + "/decisions/{decisionId}/" + action, requestId, DECISION).then().statusCode(204);
    }

    private FoldedRow foldedRow(UUID requestId) {
        return fixtures.withRequest(requestId, request -> {
            var row = Objects.requireNonNull(request.termsAndConditionsSigned());
            return new FoldedRow(row.id, row.validationStatus,
                    row.getEvidences().stream().filter(evidence -> !evidence.deleted).map(evidence -> evidence.type)
                            .toList());
        });
    }

    private record FoldedRow(UUID id, Status status, List<String> evidenceTypes) {
    }
}
