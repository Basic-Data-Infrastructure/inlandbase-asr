package org.bdinetwork.asradminportal;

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

/// %test points the relay at a port that refuses connections: the backend is down, so the relay answers 502
/// upstream-unreachable — and its detail names no internal service.
@QuarkusTest
class AdminUpstreamUnreachableRelayTest {

    @Test
    @TestSecurity(user = "arda", roles = "association-admin")
    @OidcSecurity(claims = @Claim(key = "email", value = "arda@example.org"))
    @DisplayName("a refused connection answers 502 upstream-unreachable, naming no service")
    void refusedConnection_isBadGatewayUnreachable() {
        given()
                .when().get("/api/v1/onboarding-requests")
                .then()
                .statusCode(502)
                .contentType("application/problem+json")
                .body("status", is(502))
                .body("type", endsWith(":upstream-unreachable"))
                .body("detail", not(containsString("asr-service")));
    }
}
