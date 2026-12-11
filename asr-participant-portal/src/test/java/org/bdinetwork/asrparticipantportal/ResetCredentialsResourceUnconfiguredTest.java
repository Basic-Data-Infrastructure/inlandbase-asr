package org.bdinetwork.asrparticipantportal;

import java.net.URI;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.Response;

/** Proves [ResetCredentialsResource] boots in the default test profile, where no realm is configured, and refuses the redirect instead of building one without a host. */
@QuarkusTest
class ResetCredentialsResourceUnconfiguredTest {

    private static final String REQUEST_ID = "7d1f0c52-3a9e-4b6d-8c24-1e5a9b3f6d70";

    @Test
    @DisplayName("quarkus.oidc.auth-server-url unset in the default test profile: 503, no redirect")
    void withoutAuthServerUrl_isUnavailable() {
        given()
                .redirects().follow(false)
                .when().get("/reset-credentials")
                .then()
                .statusCode(503);
    }

    @Test
    @DisplayName("the return route does not depend on the realm config: still redirects to the wizard")
    void returnRoute_worksWithoutAuthServerUrl() {
        Response response = given()
                .redirects().follow(false)
                .when().get("/reset-credentials/return?requestId=" + REQUEST_ID)
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(303);
        URI location = URI.create(response.getHeader("Location"));
        assertThat(location.getPath()).isEqualTo("/my-requests/apply");
        assertThat(location.getRawQuery()).isEqualTo("requestId=" + REQUEST_ID);
    }
}
