package org.bdinetwork.asradminportal;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.response.Response;

/// Sign-out in the admin portal ends the admin portal's session and nothing else (ADR-00033). In dev both portals sit
/// on `localhost`, where cookies are not port-scoped, so the browser sends the participant portal's session here too.
@QuarkusTest
class AdminLogoutTest {

    @Test
    @DisplayName("logout expires the admin session (incl. chunks) and leaves the participant portal's alone")
    void logout_expiresOnlyTheAdminSession() {
        Response response = given()
                .redirects().follow(false)
                .cookie("q_session_Default_admin", "encrypted-session")
                .cookie("q_session_Default_admin_chunk_1", "more-of-it")
                .cookie("q_session", "the-participant-portals-session")
                .when().get("/logout")
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getDetailedCookie("q_session_Default_admin").getMaxAge()).isZero();
        assertThat(response.getDetailedCookie("q_session_Default_admin_chunk_1").getMaxAge()).isZero();
        assertThat(response.getDetailedCookie("q_session")).isNull();
    }

    @Test
    @DisplayName("logout clears Keycloak's cookies at the Admin Realm's path, not the Participant Realm's")
    void logout_expiresKeycloakCookies_atTheAdminRealmPath() {
        Response response = given().redirects().follow(false).when().get("/logout").andReturn();

        assertThat(response.getDetailedCookie("KEYCLOAK_IDENTITY").getPath()).isEqualTo("/realms/asr-admin/");
    }

    @Test
    @DisplayName("logout expires none of the participant portal's step-up cookies: this portal has no step-up")
    void logout_emitsNoStepUpCookies() {
        Response response = given().redirects().follow(false).when().get("/logout").andReturn();

        assertThat(response.getDetailedCookie("q_session_link")).isNull();
    }
}
