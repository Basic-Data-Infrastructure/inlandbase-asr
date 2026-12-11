package org.bdinetwork.portal.bff;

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
 * Proves the authenticated {@code /api/v1/*} proxy actually re-attaches the
 * session's access token as a bearer on the upstream hop — the load-bearing
 * half of ADR-00027 the browser can never observe (it only holds the encrypted
 * cookie). A recording upstream stands in for asr-service and echoes the
 * {@code Authorization} it received, so this asserts the header REACHED the
 * service, not merely that a relay was attempted.
 * <p>
 * Lives apart from {@link ApiProxyResourceTest} on purpose: this stub retargets
 * {@code asr-service.api.url} to a live port, which would defeat that class's
 * 502-against-the-dead-%test-port assertion. {@code restrictToAnnotatedClass}
 * keeps the retarget from leaking there.
 */
@QuarkusTest
@QuarkusTestResource(value = RecordingUpstreamTestResource.class, restrictToAnnotatedClass = true)
class AuthenticatedApiProxyRelayTest {

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "email", value = "arda@example.org"))
    @DisplayName("authenticated /api/v1 relay carries the session bearer upstream")
    void authenticatedRelay_attachesSessionBearer() {
        given()
                .when().get("/api/v1/onboarding-requests")
                .then()
                .statusCode(200)
                .body(containsString("path=/v1/onboarding-requests"))
                .body(containsString("authorization=Bearer "));
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "email", value = "arda@example.org"))
    @DisplayName("authenticated PUT /api/v1/me/locale relays body and bearer upstream")
    void authenticatedLocalePutRelay_attachesSessionBearer() {
        given().header("X-Requested-With", "JavaScript")
                .contentType("text/plain")
                .body("de")
                .when().put("/api/v1/me/locale")
                .then()
                .statusCode(200)
                .body(containsString("method=PUT"))
                .body(containsString("path=/v1/me/locale"))
                .body(containsString("authorization=Bearer "));
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "email", value = "arda@example.org"))
    @DisplayName("authenticated DELETE relay forwards the request body upstream")
    void authenticatedDelete_relaysRequestBody() {
        given().header("X-Requested-With", "JavaScript")
                .contentType("application/json")
                .body("{\"reason\":\"no longer operated\"}")
                .when().delete("/api/v1/systems/abc")
                .then()
                .statusCode(200)
                .body(containsString("method=DELETE"))
                .body(containsString("body={\"reason\":\"no longer operated\"}"));
    }
}
