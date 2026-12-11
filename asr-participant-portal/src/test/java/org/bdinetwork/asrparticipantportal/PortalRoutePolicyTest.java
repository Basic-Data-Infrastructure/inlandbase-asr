package org.bdinetwork.asrparticipantportal;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.not;

import io.quarkus.test.junit.QuarkusTest;

/**
 * Pins the HTTP-layer auth policy of the SPA route space. Every authenticated
 * portal route must be caught by a {@code quarkus.http.auth.permission.*} block:
 * an uncaught route falls through to quinoa's SPA fallback and is served
 * anonymously, so the full-page navigation that is supposed to become a login
 * (a server-side 302 to Keycloak in prod) just reloads the anonymous page.
 * <p>
 * The OIDC tenant is disabled under {@code %test}, so the challenge surfaces as
 * a 401 here rather than as that 302; either way it proves the route is not
 * served publicly.
 */
@QuarkusTest
class PortalRoutePolicyTest {

    @Test
    @DisplayName("the post-login dispatch route /home is challenged, never served anonymously (COMP-669)")
    void home_withoutLogin_isChallenged() {
        given()
                .when().get("/home")
                .then()
                .statusCode(401);
    }

    @Test
    @DisplayName("the authenticated portal spaces stay challenged")
    void authenticatedSpaces_withoutLogin_areChallenged() {
        for (var path : new String[] { "/my-requests", "/participant" }) {
            given()
                    .when().get(path)
                    .then()
                    .statusCode(401);
        }
    }

    @Test
    @DisplayName("the admin space belongs to the admin portal, so this portal does not challenge it (ADR-00033)")
    void adminSpace_isNotThisPortals() {
        given()
                .when().get("/admin")
                .then()
                .statusCode(not(401));
    }

    @Test
    @DisplayName("the public route space is not challenged")
    void publicRoutes_withoutLogin_areNotChallenged() {
        // Quinoa neither builds nor serves the SPA under @QuarkusTest, so the page
        // itself is a 404 here; what this asserts is only the absence of a
        // challenge. SpaServingIT proves the same paths render against the
        // packaged artifact.
        given()
                .when().get("/register/nl")
                .then()
                .statusCode(not(401));
    }
}
