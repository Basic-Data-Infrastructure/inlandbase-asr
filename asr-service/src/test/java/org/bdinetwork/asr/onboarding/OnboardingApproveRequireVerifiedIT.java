package org.bdinetwork.asr.onboarding;

import java.util.Map;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence.Status;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasItem;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.ValidatableResponse;

/// Under a `REQUIRE_VERIFIED` promotion policy, approve refuses with a 409 while an attribute in the set is not yet
/// `Verified` and moves nothing, and succeeds once every one of them is (TDR-CORE-0071).
@QuarkusTest
@TestProfile(RequireVerifiedPromotionProfile.class)
@Tag("requires-database")
@TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
class OnboardingApproveRequireVerifiedIT {

    private static final String PATH = "/v1/onboarding-requests";

    private static final SchemeUri SCHEME_KVK = new SchemeUri("urn:iso6523:0106");

    private static final SchemeUri SCHEME_EUID = new SchemeUri("urn:bdi:legal-id:euid");

    private static final String REASON = "Checked the register extract by hand";

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    AttributeTransitions attributes;

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    @DisplayName("Pending derived identifier: 409 naming it, nothing moves")
    void approve_overAPendingDerivedIdentifier_isRefusedNamingIt_andMovesNothing() {
        var request = seedWithEveryDecisionVerified();
        var euid = addDerivedEuid(request.id, Status.Pending);
        var euidUri = fixtures.reloadIdentifier(euid).identifierUri.uri();

        approve(request.id).statusCode(409).body("errors.field", hasItem(euidUri))
                .body("detail", containsString(euidUri));

        assertThat(fixtures.reloadIdentifier(euid).validationStatus).isEqualTo(Status.Pending);
        assertThat(fixtures.reload(request.id).status()).isEqualTo(OnboardingRequest.Status.NeedsReview);
        assertThat(fixtures.allParticipants()).isEmpty();
    }

    @Test
    @DisplayName("Pending decision: 409 naming it, nothing moves")
    void approve_overAPendingDecision_isRefusedNamingIt_andMovesNothing() {
        var request = fixtures.aRequest().in(OnboardingRequest.Status.NeedsReview);
        var declared = attributes.decisionAnswers(request.id).keySet();
        var pending = declared.iterator().next();
        declared.stream().filter(decisionId -> !decisionId.equals(pending))
                .forEach(decisionId -> verify(request.id, decisionId));

        approve(request.id).statusCode(409).body("errors.field", hasItem(pending));

        assertThat(attributes.decisionAnswers(request.id)).containsEntry(pending, Status.Pending);
        assertThat(fixtures.reload(request.id).status()).isEqualTo(OnboardingRequest.Status.NeedsReview);
        assertThat(fixtures.allParticipants()).isEmpty();
    }

    @Test
    @DisplayName("every attribute Verified: approve succeeds")
    void approve_withEveryAttributeVerified_succeeds() {
        var request = seedWithEveryDecisionVerified();
        addDerivedEuid(request.id, Status.Verified);

        approve(request.id).statusCode(200);

        assertThat(fixtures.reload(request.id).status()).isEqualTo(OnboardingRequest.Status.Approved);
    }

    /// Seeds an NL request under review whose KvK is `Verified` and whose every declared decision is answered Yes.
    private OnboardingRequest seedWithEveryDecisionVerified() {
        var request = fixtures.aRequest().identifier(SCHEME_KVK, OnboardingFixtures.uniqueKvkNumber(), Status.Verified)
                .in(OnboardingRequest.Status.NeedsReview);
        attributes.decisionAnswers(request.id).keySet().forEach(decisionId -> verify(request.id, decisionId));
        return request;
    }

    private UUID addDerivedEuid(UUID requestId, Status status) {
        var euid = fixtures.addIdentifier(requestId, SCHEME_EUID, "NLNHR." + OnboardingFixtures.uniqueKvkNumber(),
                status);
        fixtures.attachAutomaticEvidence(euid.id, "EuidDerivation", AttestationType.DERIVED);
        return euid.id;
    }

    private static void verify(UUID requestId, String decisionId) {
        given().contentType(ContentType.JSON).body(Map.of("reason", REASON)).when()
                .post(PATH + "/" + requestId + "/decisions/" + decisionId + "/verify").then().statusCode(204);
    }

    private static ValidatableResponse approve(UUID requestId) {
        return given().contentType(ContentType.JSON).body(Map.of("reason", REASON)).when()
                .post(PATH + "/" + requestId + "/approve").then();
    }
}
