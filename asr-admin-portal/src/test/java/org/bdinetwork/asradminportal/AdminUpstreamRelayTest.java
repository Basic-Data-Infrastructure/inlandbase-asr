package org.bdinetwork.asradminportal;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.quarkus.test.security.oidc.Claim;
import io.quarkus.test.security.oidc.OidcSecurity;
import io.restassured.response.Response;

/// What the BFF's generic `/api/v1/*` relay does with asr-service's answers. An upstream 401 means the session's token
/// is dead: the relay must end the BFF session so the next full-page request goes through Keycloak; every other upstream
/// status leaves the session alone. The import pill's task list has no endpoint of its own, so the relay carrying it
/// through is pinned here too. One class, so one application start serves every case.
@QuarkusTest
@QuarkusTestResource(value = StatusUpstreamTestResource.class, restrictToAnnotatedClass = true)
class AdminUpstreamRelayTest {

    private static Response relay(int status) {
        return given()
                .cookie("q_session_Default_admin", "encrypted-session")
                .cookie("q_session_Default_admin_chunk_1", "more-of-it")
                .cookie("q_session", "the-participant-portals-session")
                .when().get("/api/v1/status/" + status)
                .andReturn();
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "email", value = "arda@example.org"))
    @DisplayName("upstream 401 stays 401 and expires the session cookie and its chunks")
    void upstream401_expiresTheSession() {
        Response response = relay(401);

        assertThat(response.statusCode()).isEqualTo(401);
        assertThat(response.getDetailedCookie("q_session_Default_admin").getMaxAge()).isZero();
        assertThat(response.getDetailedCookie("q_session_Default_admin_chunk_1").getMaxAge()).isZero();
        assertThat(response.getDetailedCookie("q_session")).isNull();
    }

    @ParameterizedTest
    @ValueSource(ints = { 403, 404, 409, 500, 503 })
    @TestSecurity(user = "arda", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "email", value = "arda@example.org"))
    @DisplayName("other upstream statuses pass through unchanged and leave the session alone")
    void otherStatuses_passThrough(int status) {
        Response response = relay(status);

        assertThat(response.statusCode()).isEqualTo(status);
        assertThat(response.getDetailedCookie("q_session_Default_admin")).isNull();
        assertThat(response.getDetailedCookie("q_session_Default_admin_chunk_1")).isNull();
    }

    @Test
    @TestSecurity(user = "anneke", roles = "association-admin")
    @OidcSecurity(claims = @Claim(key = "email", value = "anneke@example.org"))
    @DisplayName("GET /api/v1/background-tasks reaches asr-service's /v1/background-tasks and relays its list")
    void getBackgroundTasks_relaysUpstreamListBody() {
        Response response = given()
                .cookie("q_session_Default_admin", "encrypted-session")
                .when().get("/api/v1/background-tasks")
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.contentType()).startsWith("application/json");
        assertThat(response.jsonPath().getString("[0].id")).isEqualTo("22222222-2222-2222-2222-222222222222");
        assertThat(response.jsonPath().getString("[0].state")).isEqualTo("RUNNING");
    }
}
