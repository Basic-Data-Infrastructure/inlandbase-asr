package org.bdinetwork.portal.bff;

import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.is;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.security.TestSecurity;

/**
 * Carries the derived token endpoint on {@code GET /api/me} when the BFF has a realm configured.
 *
 * @apiNote {@code quarkus.oidc.auth-server-url} resolves at build time, so a profile setting it
 *          needs its own class and its own JVM restart.
 */
@QuarkusTest
@TestProfile(MeResourceTokenEndpointTest.AuthServerUrlConfiguredProfile.class)
class MeResourceTokenEndpointTest {

    private static final String REALM_URL = "https://id.example.test/realms/asr-participant";

    public static class AuthServerUrlConfiguredProfile implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of("quarkus.oidc.auth-server-url", REALM_URL);
        }
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    @DisplayName("tokenEndpoint is the realm's token endpoint appended to auth-server-url")
    void me_withAuthServerUrl_returnsDerivedTokenEndpoint() {
        given()
                .when().get("/api/me")
                .then()
                .statusCode(200)
                .body("tokenEndpoint", is(REALM_URL + "/protocol/openid-connect/token"));
    }
}
