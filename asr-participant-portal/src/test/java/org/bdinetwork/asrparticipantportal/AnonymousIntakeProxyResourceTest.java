package org.bdinetwork.asrparticipantportal;

import org.bdinetwork.portal.bff.RecordingUpstreamTestResource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;

import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;

/**
 * The BFF's anonymous intake proxy (D1, COMP-244 decision 2): a SEPARATE
 * {@code @PermitAll} resource on exactly the four public intake paths that
 * relays to asr-service with NO bearer, ever. A recording upstream stands in
 * for asr-service and echoes what it actually received, so each test proves the
 * relay carried no {@code Authorization} header. OIDC is disabled under
 * {@code %test}, but the HTTP permission policy is still enforced, so these
 * anonymous requests exercise the real permit blocks.
 */
@QuarkusTest
// Restricted to this class: the stub retargets asr-service.api.url, and a
// global test resource would leak that live target into ApiProxyResourceTest,
// whose 502 assertion depends on the %test dead port.
@QuarkusTestResource(value = RecordingUpstreamTestResource.class, restrictToAnnotatedClass = true)
class AnonymousIntakeProxyResourceTest {

    @Test
    @DisplayName("anonymous POST ctn-nl relays to asr-service with no bearer")
    void anonymousIntake_ctnNl_relaysWithoutBearer() {
        given().header("X-Requested-With", "JavaScript")
                .contentType("application/json").body("{}")
                .when().post("/api/v1/onboarding/ctn-nl")
                .then()
                .statusCode(200)
                .body(containsString("path=/v1/onboarding/ctn-nl"))
                .body(containsString("authorization=" + RecordingUpstreamTestResource.NO_AUTHORIZATION));
    }

    @Test
    @DisplayName("anonymous POST ctn-de relays to asr-service with no bearer")
    void anonymousIntake_ctnDe_relaysWithoutBearer() {
        given().header("X-Requested-With", "JavaScript")
                .contentType("application/json").body("{}")
                .when().post("/api/v1/onboarding/ctn-de")
                .then()
                .statusCode(200)
                .body(containsString("path=/v1/onboarding/ctn-de"))
                .body(containsString("authorization=" + RecordingUpstreamTestResource.NO_AUTHORIZATION));
    }

    @Test
    @DisplayName("anonymous POST ctn-be relays to asr-service with no bearer")
    void anonymousIntake_ctnBe_relaysWithoutBearer() {
        given().header("X-Requested-With", "JavaScript")
                .contentType("application/json").body("{}")
                .when().post("/api/v1/onboarding/ctn-be")
                .then()
                .statusCode(200)
                .body(containsString("path=/v1/onboarding/ctn-be"))
                .body(containsString("authorization=" + RecordingUpstreamTestResource.NO_AUTHORIZATION));
    }

    @Test
    @DisplayName("anonymous GET intake relays to asr-service with no bearer")
    void anonymousIntake_intake_relaysWithoutBearer() {
        given()
                .when().get("/api/v1/onboarding/intake")
                .then()
                .statusCode(200)
                .body(containsString("method=GET"))
                .body(containsString("path=/v1/onboarding/intake"))
                .body(containsString("authorization=" + RecordingUpstreamTestResource.NO_AUTHORIZATION));
    }

    @Test
    @DisplayName("a non-intake anonymous /api request stays authenticated (401)")
    void nonIntakeAnonymousRequest_isUnauthorized() {
        given()
                .when().get("/api/v1/onboarding-requests")
                .then()
                .statusCode(401);
    }

    @Test
    @DisplayName("a disallowed method on an intake path is not permitted (not relayed)")
    void wrongMethodOnIntakePath_isNotPermitted() {
        // The permit block for ctn-nl lists POST only; a GET matches the same
        // most-specific path and is denied rather than relayed — the anonymous
        // surface is a tight, method-scoped allow-list. With no identity the
        // denial surfaces as a 401 challenge (an authenticated-but-wrong caller
        // would get 403); either way it never reaches the token-free relay.
        given()
                .when().get("/api/v1/onboarding/ctn-nl")
                .then()
                .statusCode(401);
    }
}
