package org.bdinetwork.asradminportal;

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

/// A backend that is up but slower than the relay waits has not refused anything: the request may still be processed.
/// The relay must say so (504 upstream-timeout) rather than answer as if the backend were down.
@QuarkusTest
@QuarkusTestResource(value = SlowUpstreamTestResource.class, restrictToAnnotatedClass = true)
class AdminUpstreamTimeoutRelayTest {

    @Test
    @TestSecurity(user = "arda", roles = "association-admin")
    @OidcSecurity(claims = @Claim(key = "email", value = "arda@example.org"))
    @DisplayName("an upstream slower than the relay timeout answers 504 upstream-timeout, naming no service")
    void slowUpstream_isGatewayTimeout() {
        given().header("X-Requested-With", "JavaScript")
                .contentType("application/json").body("{}")
                .when().post("/api/v1/onboarding-requests/import")
                .then()
                .statusCode(504)
                .contentType("application/problem+json")
                .body("status", is(504))
                .body("type", endsWith(":upstream-timeout"))
                .body("detail", not(containsString("asr-service")));
    }
}
