package org.bdinetwork.asrparticipantportal;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import io.restassured.response.Response;

/** Proves the redirect shape ([ResetCredentialsResource]): no auth of its own, and the Location carries both the Keycloak action path and the client id Keycloak needs to render it. */
@QuarkusTest
@TestProfile(ResetCredentialsResourceTest.ResetCredentialsProfile.class)
class ResetCredentialsResourceTest {

    private static final String REALM_URL = "https://id.example.test/realms/asr-participant";
    private static final String REQUEST_ID = "7d1f0c52-3a9e-4b6d-8c24-1e5a9b3f6d70";
    private static final String SUB = "5f0c8a3e-2b7d-4c1a-9e6f-0d4b8a2c7e11";

    /** {@code quarkus.oidc.auth-server-url} has no test-profile default (see application.properties); this supplies one, mirroring {@link LogoutResourceRpInitiatedTest}. */
    public static class ResetCredentialsProfile implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of("quarkus.oidc.auth-server-url", REALM_URL);
        }
    }

    @Test
    @DisplayName("redirects anonymously to Keycloak's reset-credentials action with the client id")
    void redirectsToResetCredentialsAction() {
        Response response = given()
                .redirects().follow(false)
                .when().get("/reset-credentials")
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getHeader("Location"))
                .contains("/login-actions/reset-credentials")
                .contains("client_id=");
    }

    @Test
    @DisplayName("carries a request-id through as a redirect_uri naming the return route, not the wizard")
    void carriesRequestIdIntoRedirectUri() {
        Response response = given()
                .redirects().follow(false)
                .when().get("/reset-credentials?request-id=" + REQUEST_ID)
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(303);
        String location = response.getHeader("Location");
        String redirectUri = queryParameter(URI.create(location), "redirect_uri");
        assertThat(redirectUri).endsWith("/reset-credentials/return?requestId=" + REQUEST_ID);
        assertThat(redirectUri).doesNotContain("/my-requests/apply");
    }

    @Test
    @DisplayName("rejects a request-id that is not a UUID before sending the applicant to Keycloak")
    void rejectsNonUuidRequestId() {
        Response response = given()
                .redirects().follow(false)
                .when().get("/reset-credentials?request-id=not-a-uuid")
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(400);
        assertThat(response.getHeader("Location")).isNull();
    }

    @Test
    @DisplayName("the return route drops code, session_state and iss and lands on the wizard with only the request id")
    void returnRouteStripsKeycloakParameters() {
        Response response = given()
                .redirects().follow(false)
                .when().get("/reset-credentials/return?requestId=" + REQUEST_ID
                        + "&code=C1&session_state=S&iss=I")
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(303);
        URI location = URI.create(response.getHeader("Location"));
        assertThat(location.getPath()).isEqualTo("/my-requests/apply");
        assertThat(location.getRawQuery()).isEqualTo("requestId=" + REQUEST_ID);
    }

    @Test
    @DisplayName("the return route rejects a request id that is not a UUID, without a Location")
    void returnRouteRejectsNonUuidRequestId() {
        Response response = given()
                .redirects().follow(false)
                .when().get("/reset-credentials/return?requestId=not-a-uuid")
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(400);
        assertThat(response.getHeader("Location")).isNull();
    }

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = { "/reset-credentials/return", "/reset-credentials/return?requestId=" })
    @DisplayName("the return route sends a missing or blank request id to the default landing")
    void returnRouteWithoutRequestIdGoesToDefaultLanding(String path) {
        Response response = given()
                .redirects().follow(false)
                .when().get(path)
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(303);
        URI location = URI.create(response.getHeader("Location"));
        assertThat(location.getPath()).isEqualTo("/");
        assertThat(location.getRawQuery()).isNull();
    }

    @Test
    @DisplayName("carries a sub through to Keycloak as sub")
    void carriesSubToKeycloak() {
        Response response = given()
                .redirects().follow(false)
                .when().get("/reset-credentials?sub=" + SUB)
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getHeader("Location")).contains("&sub=" + SUB);
    }

    @Test
    @DisplayName("rejects a sub that is not a Keycloak user id instead of forwarding it")
    void rejectsNonUuidSub() {
        Response response = given()
                .redirects().follow(false)
                .when().get("/reset-credentials?sub=alice@acme.example")
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(400);
        assertThat(response.getHeader("Location")).isNull();
    }

    /** The decoded value of the named query parameter; fails with a clear message when it is absent. */
    private static String queryParameter(URI uri, String name) {
        for (String pair : uri.getRawQuery().split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0 && pair.substring(0, eq).equals(name)) {
                return URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8);
            }
        }
        throw new AssertionError("no " + name + " parameter in " + uri);
    }
}
