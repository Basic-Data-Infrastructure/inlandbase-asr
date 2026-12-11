package org.bdinetwork.asradminportal;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.not;

import io.quarkus.test.junit.QuarkusTest;

/// Pins the HTTP-layer auth policy of the admin portal: every admin route is challenged, never served anonymously by
/// Quinoa's SPA fallback, because a full-page navigation there is what turns "signed out" into a login. The OIDC tenant
/// is disabled under `%test`, so the challenge is a 401 here rather than the 302 to Keycloak it is live.
@QuarkusTest
class AdminPortalRoutePolicyTest {

    @Test
    @DisplayName("the admin space and the API are challenged")
    void adminSpace_withoutLogin_isChallenged() {
        for (var path : new String[] { "/admin", "/admin/requests", "/admin/settings",
                "/api/v1/onboarding-requests" }) {
            given().when().get(path).then().statusCode(401);
        }
    }

    @Test
    @DisplayName("the session probe answers an anonymous caller without a challenge")
    void sessionProbe_withoutLogin_isNoContent() {
        given().when().get("/api/me").then().statusCode(204);
    }

    @Test
    @DisplayName("the root stays public: it only redirects into /admin, client-side")
    void root_withoutLogin_isNotChallenged() {
        given().when().get("/").then().statusCode(not(401));
    }
}
