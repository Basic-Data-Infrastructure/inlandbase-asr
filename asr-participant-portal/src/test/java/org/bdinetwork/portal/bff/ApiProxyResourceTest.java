package org.bdinetwork.portal.bff;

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

/**
 * The relay itself needs asr-service and is exercised end-to-end in COMP-239;
 * here we pin the BFF-side contract: the auth gate, and that an authenticated
 * call is actually relayed (surfacing as 502 — %test points the target at a
 * port that refuses connections, so a 502 proves the proxy tried the hop with
 * the session's access token in hand).
 */
@QuarkusTest
class ApiProxyResourceTest {

    @Test
    @DisplayName("no login: 401, nothing relayed")
    void proxy_withoutLogin_isUnauthorized() {
        given()
                .when().get("/api/v1/onboarding-requests")
                .then()
                .statusCode(401);
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "email", value = "arda@example.org"))
    @DisplayName("logged in but asr-service down: 502 upstream-unreachable problem body, naming no service")
    void proxy_withIdentityButServiceDown_isBadGateway() {
        given()
                .when().get("/api/v1/onboarding-requests")
                .then()
                .statusCode(502)
                .contentType("application/problem+json")
                .body("title", is("Bad Gateway"))
                .body("status", is(502))
                .body("type", endsWith(":upstream-unreachable"))
                .body("detail", not(containsString("asr-service")));
    }
}
