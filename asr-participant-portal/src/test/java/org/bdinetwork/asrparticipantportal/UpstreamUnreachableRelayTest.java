package org.bdinetwork.asrparticipantportal;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.endsWith;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.quarkus.test.security.oidc.Claim;
import io.quarkus.test.security.oidc.OidcSecurity;
import io.restassured.response.ValidatableResponse;

/// %test points every relay at a port that refuses connections: the backend is down, so the participant-only relays
/// answer 502 upstream-unreachable, with a detail that names no internal service. (`ApiProxyResourceTest` pins the same
/// for the shared `/api` relay.)
@QuarkusTest
class UpstreamUnreachableRelayTest {

    private static void assertUpstreamUnreachable(ValidatableResponse response) {
        response.statusCode(502)
                .contentType("application/problem+json")
                .body("status", is(502))
                .body("type", endsWith(":upstream-unreachable"))
                .body("detail", not(containsString("asr-service")));
    }

    @Test
    @TestSecurity(user = "req", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "email", value = "requester@inlandbase.com"))
    @DisplayName("the onboarding edit relay answers a refused connection with 502 upstream-unreachable")
    void onboardingEdit_refusedConnection_isUnreachable() {
        assertUpstreamUnreachable(given().when().get("/api/v1/onboarding/edit?country=NL").then());
    }

    @Test
    @DisplayName("the anonymous intake relay answers a refused connection with 502 upstream-unreachable")
    void anonymousIntake_refusedConnection_isUnreachable() {
        assertUpstreamUnreachable(given().header("X-Requested-With", "JavaScript")
                .contentType("application/json").body("{}")
                .when().post("/api/v1/onboarding/ctn-nl").then());
    }
}
