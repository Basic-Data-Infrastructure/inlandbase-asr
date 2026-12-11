package org.bdinetwork.portal.bff;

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

/// An upstream 401 means the session's token is dead: the relay must end the BFF session so the next full-page request
/// goes through Keycloak. Every other upstream status leaves the session alone.
@QuarkusTest
@QuarkusTestResource(value = StatusUpstreamTestResource.class, restrictToAnnotatedClass = true)
class UpstreamUnauthorizedRelayTest {

    private static Response relay(int status) {
        return given()
                .cookie("q_session", "encrypted-session")
                .cookie("q_session_chunk_1", "more-of-it")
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
        assertThat(response.getDetailedCookie("q_session").getMaxAge()).isZero();
        assertThat(response.getDetailedCookie("q_session_chunk_1").getMaxAge()).isZero();
    }

    @ParameterizedTest
    @ValueSource(ints = { 403, 404, 409, 500, 503 })
    @TestSecurity(user = "arda", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "email", value = "arda@example.org"))
    @DisplayName("other upstream statuses pass through unchanged and leave the session alone")
    void otherStatuses_passThrough(int status) {
        Response response = relay(status);

        assertThat(response.statusCode()).isEqualTo(status);
        assertThat(response.getDetailedCookie("q_session")).isNull();
        assertThat(response.getDetailedCookie("q_session_chunk_1")).isNull();
    }
}
