package org.bdinetwork.asrparticipantportal;

import org.bdinetwork.portal.bff.RecordingUpstreamTestResource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;

import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.quarkus.test.security.oidc.Claim;
import io.quarkus.test.security.oidc.OidcSecurity;

/**
 * The BFF's authenticated onboarding-edit proxy (COMP-289). The descriptor edit
 * lookup ({@code GET /v1/onboarding/edit}) and the per-country applicant edit
 * ({@code PUT /v1/onboarding/ctn-{cc}/{requestId}}) are requestor-authenticated
 * on asr-service, so — unlike the anonymous intake surface — they MUST relay
 * with the session bearer. They share the {@code /api/v1/onboarding} class-path
 * literal with the {@code @PermitAll} {@link AnonymousIntakeProxyResource}, so
 * these tests double as the regression that the anonymous resource does NOT
 * shadow them token-free: a recording upstream echoes the {@code Authorization}
 * it received, proving the bearer reached asr-service, and an unauthenticated
 * call is challenged (401) rather than relayed.
 */
@QuarkusTest
// Restricted to this class: the stub retargets asr-service.api.url, and a global
// test resource would leak that live target into ApiProxyResourceTest's 502
// assertion against the %test dead port.
@QuarkusTestResource(value = RecordingUpstreamTestResource.class, restrictToAnnotatedClass = true)
class OnboardingEditProxyResourceTest {

    private static final String REQUEST_ID = "3fa85f64-5717-4562-b3fc-2c963f66afa6";

    @Test
    @TestSecurity(user = "req", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "email", value = "requester@inlandbase.com"))
    @DisplayName("authenticated GET edit lookup relays to asr-service with the session bearer")
    void editLookup_relaysWithBearer() {
        given()
                .when().get("/api/v1/onboarding/edit?country=NL")
                .then()
                .statusCode(200)
                .body(containsString("method=GET"))
                .body(containsString("path=/v1/onboarding/edit"))
                .body(containsString("authorization=Bearer "));
    }

    @Test
    @TestSecurity(user = "req", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "email", value = "requester@inlandbase.com"))
    @DisplayName("authenticated PUT ctn-nl edit relays to asr-service with the session bearer")
    void editCtnNl_relaysWithBearer() {
        given().header("X-Requested-With", "JavaScript")
                .contentType("application/json").body("{}")
                .when().put("/api/v1/onboarding/ctn-nl/" + REQUEST_ID)
                .then()
                .statusCode(200)
                .body(containsString("method=PUT"))
                .body(containsString("path=/v1/onboarding/ctn-nl/" + REQUEST_ID))
                .body(containsString("authorization=Bearer "));
    }

    @Test
    @TestSecurity(user = "req", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "email", value = "requester@inlandbase.com"))
    @DisplayName("authenticated PUT ctn-de edit relays to asr-service with the session bearer")
    void editCtnDe_relaysWithBearer() {
        given().header("X-Requested-With", "JavaScript")
                .contentType("application/json").body("{}")
                .when().put("/api/v1/onboarding/ctn-de/" + REQUEST_ID)
                .then()
                .statusCode(200)
                .body(containsString("path=/v1/onboarding/ctn-de/" + REQUEST_ID))
                .body(containsString("authorization=Bearer "));
    }

    @Test
    @TestSecurity(user = "req", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "email", value = "requester@inlandbase.com"))
    @DisplayName("authenticated PUT ctn-be edit relays to asr-service with the session bearer")
    void editCtnBe_relaysWithBearer() {
        given().header("X-Requested-With", "JavaScript")
                .contentType("application/json").body("{}")
                .when().put("/api/v1/onboarding/ctn-be/" + REQUEST_ID)
                .then()
                .statusCode(200)
                .body(containsString("path=/v1/onboarding/ctn-be/" + REQUEST_ID))
                .body(containsString("authorization=Bearer "));
    }

    @Test
    @DisplayName("anonymous GET edit lookup is challenged (401), never relayed token-free")
    void editLookup_anonymous_isUnauthorized() {
        given()
                .when().get("/api/v1/onboarding/edit?country=NL")
                .then()
                .statusCode(401);
    }

    @Test
    @DisplayName("anonymous PUT ctn-nl edit is challenged (401), never relayed token-free")
    void editCtnNl_anonymous_isUnauthorized() {
        given().header("X-Requested-With", "JavaScript")
                .contentType("application/json").body("{}")
                .when().put("/api/v1/onboarding/ctn-nl/" + REQUEST_ID)
                .then()
                .statusCode(401);
    }
}
