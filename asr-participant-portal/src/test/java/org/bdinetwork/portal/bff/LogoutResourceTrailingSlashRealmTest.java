package org.bdinetwork.portal.bff;

import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import io.restassured.response.Response;

/**
 * A realm URL configured with a trailing slash still addresses {@code end_session}.
 *
 * @apiNote Keycloak is reached by redirecting the browser. A malformed URL here is one the user's
 *          browser follows, not one the BFF can retry.
 */
@QuarkusTest
@TestProfile(LogoutResourceTrailingSlashRealmTest.TrailingSlashRealmProfile.class)
class LogoutResourceTrailingSlashRealmTest {

    private static final String REALM_URL_WITH_SLASH = "https://id.example.test/realms/asr-participant/";

    public static class TrailingSlashRealmProfile implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of(
                    "portal.logout.rp-initiated", "true",
                    "portal.logout.clear-keycloak-cookies", "false",
                    "quarkus.oidc.auth-server-url", REALM_URL_WITH_SLASH);
        }
    }

    @Test
    @DisplayName("the end_session redirect carries one slash, not the two the configured URL implies")
    void logout_whenRealmUrlEndsInASlash_redirectsWithoutADoubleSlash() {
        Response response = given().redirects().follow(false).when().get("/logout").andReturn();

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getHeader("Location"))
                .startsWith("https://id.example.test/realms/asr-participant/protocol/openid-connect/logout")
                .doesNotContain("asr-participant//protocol");
    }
}
