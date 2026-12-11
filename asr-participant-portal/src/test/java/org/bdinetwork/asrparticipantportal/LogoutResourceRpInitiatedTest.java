package org.bdinetwork.asrparticipantportal;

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
 * Logout as a deployed environment runs it: Keycloak lives on another host, so its
 * cookies are untouchable and only RP-initiated {@code end_session} can end the
 * SSO session. Without this, expiring the BFF session alone leaves Keycloak
 * silently re-authenticating the same user on the next authorize — logout appears
 * to do nothing.
 */
@QuarkusTest
@TestProfile(LogoutResourceRpInitiatedTest.RpInitiatedLogoutProfile.class)
class LogoutResourceRpInitiatedTest {

    private static final String REALM_URL = "https://id.example.test/realms/asr-participant";

    /** Mirrors the {@code %prod} pairing: no cookie clearing, RP-initiated logout on. */
    public static class RpInitiatedLogoutProfile implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of(
                    "portal.logout.rp-initiated", "true",
                    "portal.logout.clear-keycloak-cookies", "false",
                    "quarkus.oidc.auth-server-url", REALM_URL);
        }
    }

    @Test
    @DisplayName("logout 303s to Keycloak's end_session endpoint with the client id and a return to the landing")
    void logout_whenRpInitiated_redirectsToEndSessionEndpoint() {
        Response response = logout();

        assertThat(response.statusCode()).isEqualTo(303);
        String location = response.getHeader("Location");
        assertThat(location).startsWith(REALM_URL + "/protocol/openid-connect/logout");
        // client_id stands in for an id_token_hint, so this works even with no session to read.
        assertThat(location).contains("client_id=asr-frontend");
        // Keycloak returns the browser here itself; the URI must be registered on the client.
        assertThat(location).contains("post_logout_redirect_uri=http");
    }

    @Test
    @DisplayName("logout still expires the BFF session cookies before handing off to Keycloak")
    void logout_whenRpInitiated_stillExpiresBffSessionCookies() {
        Response response = given()
                .redirects().follow(false)
                .cookie("q_session", "encrypted-session")
                .cookie("q_session_chunk_1", "more-of-it")
                .when().get("/logout")
                .andReturn();

        assertThat(response.getDetailedCookie("q_session").getMaxAge()).isZero();
        assertThat(response.getDetailedCookie("q_session_chunk_1").getMaxAge()).isZero();
        assertThat(response.getDetailedCookie("q_session_link").getMaxAge()).isZero();
    }

    @Test
    @DisplayName("logout leaves Keycloak's browser cookies alone when it cannot reach them")
    void logout_whenClearingDisabled_doesNotTouchKeycloakCookies() {
        Response response = logout();

        assertThat(response.getDetailedCookie("KEYCLOAK_IDENTITY")).isNull();
        assertThat(response.getDetailedCookie("KEYCLOAK_SESSION")).isNull();
    }

    /** A logout GET with no session cookies, redirects left unfollowed so the 303 is observable. */
    private static Response logout() {
        return given().redirects().follow(false).when().get("/logout").andReturn();
    }
}
