package org.bdinetwork.asrparticipantportal;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.Response;

/**
 * Logout in its LOCAL, same-cookie-host mode ([LogoutResource]) — the dev default.
 * Proves the two things "Sign out" must do without an OIDC end_session: expire the
 * BFF session cookie(s) so the SPA is logged out of the BFF, expire Keycloak's
 * browser cookies so the next login prompts and a different user can sign in, then
 * land on the public root. A JAX-RS resource at {@code /logout} also shadows
 * Quinoa's SPA routing, which used to serve {@code /logout} as a blank SPA route —
 * the reason logout was a silent no-op. The deployed counterpart, where Keycloak
 * is another host, is [LogoutResourceRpInitiatedTest].
 */
@QuarkusTest
class LogoutResourceTest {

    @Test
    @DisplayName("logout expires the BFF session cookies (incl. chunks) and 303s to the landing")
    void logout_expiresBffSessionCookies_redirectsToLanding() {
        Response response = given()
                .redirects().follow(false)
                .cookie("q_session", "encrypted-session")
                .cookie("q_session_chunk_1", "more-of-it")
                .when().get("/logout")
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getHeader("Location")).endsWith("/");
        assertThat(response.getDetailedCookie("q_session").getMaxAge()).isZero();
        assertThat(response.getDetailedCookie("q_session_chunk_1").getMaxAge()).isZero();
    }

    @Test
    @DisplayName("logout leaves another portal's session alone — on localhost the browser sends both (ADR-00033)")
    void logout_leavesTheAdminPortalsSessionAlone() {
        Response response = given()
                .redirects().follow(false)
                .cookie("q_session", "encrypted-session")
                .cookie("q_session_Default_admin", "the-admin-portals-session")
                .when().get("/logout")
                .andReturn();

        assertThat(response.getDetailedCookie("q_session").getMaxAge()).isZero();
        assertThat(response.getDetailedCookie("q_session_Default_admin"))
                .as("signing out of the participant portal must not sign the admin portal out").isNull();
    }

    @Test
    @DisplayName("logout expires Keycloak's browser cookies at the realm path so the next login prompts")
    void logout_expiresKeycloakBrowserCookies() {
        Response response = logout();

        var identity = response.getDetailedCookie("KEYCLOAK_IDENTITY");
        assertThat(identity).isNotNull();
        assertThat(identity.getMaxAge()).isZero();
        assertThat(identity.getPath()).isEqualTo("/realms/asr-participant/");
        assertThat(response.getDetailedCookie("KEYCLOAK_SESSION").getMaxAge()).isZero();
    }

    @Test
    @DisplayName("logout proactively expires the eHerkenning step-up (link tenant) session cookie at /link")
    void logout_expiresEherkenningLinkSessionCookie_atLinkPath() {
        // No cookies sent: the /link-scoped session cookie is never delivered to /logout (path /),
        // so this must be emitted blind — proving the fix does not depend on reading the incoming cookie.
        Response response = logout();

        var linkSession = response.getDetailedCookie("q_session_link");
        assertThat(linkSession).isNotNull();
        assertThat(linkSession.getMaxAge()).isZero();
        assertThat(linkSession.getPath()).isEqualTo("/link");
        assertThat(response.getDetailedCookie("q_session_link_chunk_1").getMaxAge()).isZero();
        assertThat(response.getDetailedCookie("q_session_link_chunk_1").getPath()).isEqualTo("/link");
    }

    @Test
    @DisplayName("logout expires the step-up request-id and outcome cookies, which outlive their own round")
    void logout_expiresStepUpRoundCookies_atLinkPath() {
        Response response = logout();

        // Both are /link-scoped and so never reach /logout either; they are expired blind for the same reason the
        // link session cookie above is. Surviving logout, they would answer the next user's /link/callback from
        // the previous user's round.
        var requestId = response.getDetailedCookie(LinkStepUpResource.REQUEST_ID_COOKIE);
        assertThat(requestId).isNotNull();
        assertThat(requestId.getMaxAge()).isZero();
        assertThat(requestId.getPath()).isEqualTo("/link");

        var outcome = response.getDetailedCookie(LinkStepUpResource.OUTCOME_COOKIE);
        assertThat(outcome).isNotNull();
        assertThat(outcome.getMaxAge()).isZero();
        assertThat(outcome.getPath()).isEqualTo("/link");
    }

    @Test
    @DisplayName("logout works for an already-anonymous caller: still 303s to the landing")
    void logout_whenNotLoggedIn_stillRedirectsToLanding() {
        Response response = logout();

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getHeader("Location")).endsWith("/");
    }

    /** A logout GET with no session cookies, redirects left unfollowed so the 303 is observable. */
    private static Response logout() {
        return given().redirects().follow(false).when().get("/logout").andReturn();
    }
}
