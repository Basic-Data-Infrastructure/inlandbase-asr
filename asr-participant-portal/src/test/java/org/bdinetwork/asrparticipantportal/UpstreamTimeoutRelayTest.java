package org.bdinetwork.asrparticipantportal;

import org.bdinetwork.portal.bff.SlowUpstreamTestResource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.endsWith;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;

import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.quarkus.test.security.oidc.Claim;
import io.quarkus.test.security.oidc.OidcSecurity;
import io.restassured.response.ValidatableResponse;

/// A backend that is up but slower than the relay waits has not refused anything: the request may still be processed.
/// Every relay this BFF runs must say so (504 upstream-timeout) rather than answer as if the backend were down.
@QuarkusTest
@QuarkusTestResource(value = SlowUpstreamTestResource.class, restrictToAnnotatedClass = true)
class UpstreamTimeoutRelayTest {

    private static void assertUpstreamTimeout(ValidatableResponse response) {
        response.statusCode(504)
                .contentType("application/problem+json")
                .body("status", is(504))
                .body("type", endsWith(":upstream-timeout"))
                .body("detail", not(containsString("asr-service")));
    }

    @Test
    @TestSecurity(user = "req", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "email", value = "requester@inlandbase.com"))
    @DisplayName("the authenticated /api relay answers a slow upstream with 504 upstream-timeout")
    void apiProxy_slowUpstream_isGatewayTimeout() {
        assertUpstreamTimeout(given().when().get("/api/v1/onboarding-requests").then());
    }

    @Test
    @TestSecurity(user = "req", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "email", value = "requester@inlandbase.com"))
    @DisplayName("the onboarding edit relay answers a slow upstream with 504 upstream-timeout")
    void onboardingEdit_slowUpstream_isGatewayTimeout() {
        assertUpstreamTimeout(given().when().get("/api/v1/onboarding/edit?country=NL").then());
    }

    @Test
    @DisplayName("the anonymous intake relay answers a slow upstream with 504 upstream-timeout")
    void anonymousIntake_slowUpstream_isGatewayTimeout() {
        assertUpstreamTimeout(given().header("X-Requested-With", "JavaScript")
                .contentType("application/json").body("{}")
                .when().post("/api/v1/onboarding/ctn-nl").then());
    }
}
