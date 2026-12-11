package org.bdinetwork.asrparticipantportal;

import org.bdinetwork.portal.bff.SessionTokenRefresher;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import io.quarkus.test.InjectMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// Pins [SessionRefreshResource]'s contract: only a signed-in caller can ask for fresh tokens, and asking for them runs
/// the refresh that re-issues the session cookie.
@QuarkusTest
class SessionRefreshResourceTest {

    @InjectMock
    SessionTokenRefresher refresher;

    @Test
    @DisplayName("no login: 401, nothing refreshed")
    void refresh_withoutLogin_isUnauthorized() {
        given()
                .header("X-Requested-With", "JavaScript")
                .when().post("/api/session/refresh")
                .then()
                .statusCode(401);

        verify(refresher, never()).refreshSession(any(), any());
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @DisplayName("logged in: the session's tokens are refreshed and the answer is 204")
    void refresh_withLogin_refreshesTheSession() {
        given()
                .header("X-Requested-With", "JavaScript")
                .when().post("/api/session/refresh")
                .then()
                .statusCode(204);

        verify(refresher).refreshSession(any(), any());
    }
}
