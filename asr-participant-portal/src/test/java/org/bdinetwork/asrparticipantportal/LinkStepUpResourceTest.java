package org.bdinetwork.asrparticipantportal;

import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.quarkus.test.security.oidc.Claim;
import io.quarkus.test.security.oidc.OidcSecurity;
import io.restassured.response.Response;

/**
 * The BFF's eHerkenning one-shot step-up callback ([LinkStepUpResource]): proves the load-bearing server-side half of
 * D4 the browser can never observe — the callback forwards the fresh realm-signed token to asr-service's unchanged
 * {@code /eherkenning/token} endpoint (bearer AND body), maps each {@code StepUpResultResp} outcome onto the SPA wizard
 * Step-2 redirect, and never leaks the token to the browser. The interactive idp_link redirect dance itself is only
 * provable in a real browser (see {@code BffLinkStepUpBrowserE2EIT}).
 * <p>
 * A recording upstream stands in for asr-service and answers a matched/mismatch/abandoned body (or a refusal) keyed off the request
 * id, but only when the forward genuinely carried the token both ways — so asserting the matched outcome is also
 * asserting the token reached the service server-side. The request id rides the {@code /link}-scoped cookie the start
 * endpoint sets, so the tests seed that cookie directly.
 */
@QuarkusTest
@QuarkusTestResource(value = RecordingStepUpUpstreamTestResource.class, restrictToAnnotatedClass = true)
class LinkStepUpResourceTest {

    @BeforeEach
    void forgetEarlierForwards() {
        RecordingStepUpUpstreamTestResource.resetForwards();
    }

    @Test
    @DisplayName("start stashes the request id in a /link-scoped cookie and 302s to /link/callback")
    void start_setsLinkScopedCookie_andRedirectsToCallback() {
        var requestId = RecordingStepUpUpstreamTestResource.MATCHED_ID;

        Response response = given()
                .redirects().follow(false)
                .when().get("/link/" + requestId)
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getHeader("Location")).endsWith("/link/callback");
        var cookie = response.getDetailedCookie(LinkStepUpResource.REQUEST_ID_COOKIE);
        assertThat(cookie).isNotNull();
        assertThat(cookie.getValue()).isEqualTo(requestId.toString());
        assertThat(cookie.getPath()).isEqualTo("/link");
    }

    @Test
    @DisplayName("start expires the link-tenant session, so the callback cannot answer from an earlier round")
    void start_expiresLinkTenantSession_soTheRoundReachesTheBrokerAgain() {
        var requestId = RecordingStepUpUpstreamTestResource.MATCHED_ID;

        Response response = given()
                .redirects().follow(false)
                .when().get("/link/" + requestId)
                .andReturn();

        var session = response.getDetailedCookie(LinkStepUpResource.SESSION_COOKIE_BASE);
        assertThat(session).as("the link tenant session cookie must be expired by start").isNotNull();
        assertThat(session.getMaxAge()).isZero();
        assertThat(session.getPath()).isEqualTo("/link");
        for (int chunk = 1; chunk <= LinkStepUpResource.MAX_SESSION_CHUNKS; chunk++) {
            var chunkCookie = response.getDetailedCookie(LinkStepUpResource.SESSION_COOKIE_BASE + "_chunk_" + chunk);
            assertThat(chunkCookie).as("chunk %d of the link session must be expired too", chunk).isNotNull();
            assertThat(chunkCookie.getMaxAge()).isZero();
        }
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "kvk", value = "90012345"))
    @DisplayName("callback forwards a matched token server-side and 302s to Step 2 with outcome=matched")
    void callback_matched_redirectsToStepTwoMatched() {
        Response response = callbackWithRequestId(RecordingStepUpUpstreamTestResource.MATCHED_ID.toString());

        assertThat(response.statusCode()).isEqualTo(303);
        var location = response.getHeader("Location");
        assertThat(location)
                .contains("/my-requests/apply?requestId=" + RecordingStepUpUpstreamTestResource.MATCHED_ID)
                .contains("step=2")
                .contains("stepup=matched");
        // The token never rode to the browser — not in the redirect target, not in any response header.
        assertThat(location).doesNotContain("eyJ");
        assertThat(response.getHeaders().asList().stream().noneMatch(h -> h.getValue().contains("eyJ"))).isTrue();
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "kvk", value = "00000000"))
    @DisplayName("callback maps a flagged result to outcome=mismatch")
    void callback_mismatch_redirectsToStepTwoMismatch() {
        Response response = callbackWithRequestId(RecordingStepUpUpstreamTestResource.MISMATCH_ID.toString());

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getHeader("Location")).contains("stepup=mismatch");
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @DisplayName("callback maps an unmatched-nothing-persisted result to outcome=abandoned")
    void callback_abandoned_redirectsToStepTwoAbandoned() {
        Response response = callbackWithRequestId(RecordingStepUpUpstreamTestResource.ABANDONED_ID.toString());

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getHeader("Location")).contains("stepup=abandoned");
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @DisplayName("callback maps a refusal for too-low assurance to outcome=insufficient-assurance and records it")
    void callback_insufficientAssurance_redirectsAndRecordsOutcome() {
        Response response = callbackWithRequestId(
                RecordingStepUpUpstreamTestResource.INSUFFICIENT_ASSURANCE_ID.toString());

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getHeader("Location")).contains("stepup=insufficient-assurance");
        assertThat(response.getDetailedCookie(LinkStepUpResource.OUTCOME_COOKIE).getValue())
                .isEqualTo("insufficient-assurance");
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @DisplayName("callback maps a refusal for a missing KvK number to outcome=missing-kvk and records it")
    void callback_missingKvk_redirectsAndRecordsOutcome() {
        Response response = callbackWithRequestId(RecordingStepUpUpstreamTestResource.MISSING_KVK_ID.toString());

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getHeader("Location")).contains("stepup=missing-kvk");
        assertThat(response.getDetailedCookie(LinkStepUpResource.OUTCOME_COOKIE).getValue())
                .isEqualTo("missing-kvk");
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @DisplayName("a replayed callback after a missing-KvK round answers from the cookie and forwards nothing")
    void callback_replayAfterMissingKvk_forwardsNothing() {
        Response response = given()
                .redirects().follow(false)
                .cookie(LinkStepUpResource.REQUEST_ID_COOKIE,
                        RecordingStepUpUpstreamTestResource.MISSING_KVK_ID.toString())
                .cookie(LinkStepUpResource.OUTCOME_COOKIE, "missing-kvk")
                .when().get("/link/callback")
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getHeader("Location")).contains("stepup=missing-kvk");
        assertThat(RecordingStepUpUpstreamTestResource.forwardCount()).isZero();
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @DisplayName("callback maps every other refusal (other 400 type, unparseable 400, 500) to outcome=abandoned")
    void callback_otherRefusals_areAbandoned() {
        for (var id : new UUID[] { RecordingStepUpUpstreamTestResource.BAD_TOKEN_ID,
                RecordingStepUpUpstreamTestResource.UNPARSEABLE_400_ID,
                RecordingStepUpUpstreamTestResource.SERVER_ERROR_ID }) {
            Response response = callbackWithRequestId(id.toString());

            assertThat(response.statusCode()).isEqualTo(303);
            assertThat(response.getHeader("Location")).as(id.toString()).contains("stepup=abandoned");
        }
        assertThat(RecordingStepUpUpstreamTestResource.servedStatuses()).containsExactly(400, 400, 500);
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @DisplayName("a replayed callback after an insufficient-assurance round answers from the cookie and forwards nothing")
    void callback_replayAfterInsufficientAssurance_forwardsNothing() {
        Response response = given()
                .redirects().follow(false)
                .cookie(LinkStepUpResource.REQUEST_ID_COOKIE,
                        RecordingStepUpUpstreamTestResource.INSUFFICIENT_ASSURANCE_ID.toString())
                .cookie(LinkStepUpResource.OUTCOME_COOKIE, "insufficient-assurance")
                .when().get("/link/callback")
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getHeader("Location")).contains("stepup=insufficient-assurance");
        assertThat(RecordingStepUpUpstreamTestResource.forwardCount()).isZero();
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @DisplayName("callback with no request-id cookie falls back to /my-requests, forwarding nothing")
    void callback_withoutCookie_fallsBackToMyRequests() {
        Response response = given()
                .redirects().follow(false)
                .when().get("/link/callback")
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getHeader("Location")).endsWith("/my-requests");
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "kvk", value = "90012345"))
    @DisplayName("callback records the outcome at /link and leaves the request-id cookie untouched")
    void callback_recordsTheOutcome_andLeavesTheRequestIdCookieUntouched() {
        Response response = callbackWithRequestId(RecordingStepUpUpstreamTestResource.MATCHED_ID.toString());

        var outcome = response.getDetailedCookie(LinkStepUpResource.OUTCOME_COOKIE);
        assertThat(outcome).isNotNull();
        assertThat(outcome.getValue()).isEqualTo("matched");
        assertThat(outcome.getPath()).isEqualTo("/link");
        // The response must not touch the request-id cookie at all. A callback replayed out of history needs it
        // to know which wizard to return to, and expiring it here is what stranded the applicant on the list.
        assertThat(response.getDetailedCookie(LinkStepUpResource.REQUEST_ID_COOKIE)).isNull();
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "kvk", value = "90012345"))
    @DisplayName("a replayed callback answers from the recorded outcome and forwards no second token")
    void callback_replayed_answersFromRecordedOutcome_andForwardsNothing() {
        var requestId = RecordingStepUpUpstreamTestResource.MATCHED_ID.toString();
        callbackWithRequestId(requestId);
        var forwardsAfterTheRealRound = RecordingStepUpUpstreamTestResource.forwardCount();

        // What the browser sends when Back replays the consumed broker round: both cookies still present.
        Response replay = given()
                .redirects().follow(false)
                .cookie(LinkStepUpResource.REQUEST_ID_COOKIE, requestId)
                .cookie(LinkStepUpResource.OUTCOME_COOKIE, "matched")
                .when().get("/link/callback")
                .andReturn();

        assertThat(replay.statusCode()).isEqualTo(303);
        assertThat(replay.getHeader("Location"))
                .as("a replay returns the applicant to the wizard step they were on, not to the request list")
                .contains("/my-requests/apply?requestId=" + requestId)
                .contains("step=2")
                .contains("stepup=matched");
        assertThat(RecordingStepUpUpstreamTestResource.forwardCount())
                .as("a replay records no second step-up")
                .isEqualTo(forwardsAfterTheRealRound);
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "kvk", value = "90012345"))
    @DisplayName("callback treats a Keycloak error response as abandoned and forwards nothing")
    void callback_keycloakError_isAbandoned_andForwardsNothing() {
        Response response = given()
                .redirects().follow(false)
                .cookie(LinkStepUpResource.REQUEST_ID_COOKIE,
                        RecordingStepUpUpstreamTestResource.MATCHED_ID.toString())
                .queryParam("error", "temporarily_unavailable")
                .queryParam("error_description", "authentication_expired")
                .when().get("/link/callback")
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getHeader("Location")).contains("stepup=abandoned");
        assertThat(RecordingStepUpUpstreamTestResource.forwardCount())
                .as("a refused round has no fresh brokered claims to forward")
                .isZero();
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @OidcSecurity(claims = @Claim(key = "kvk", value = "90012345"))
    @DisplayName("callback treats a failed idp_link action as abandoned and forwards nothing")
    void callback_failedLinkAction_isAbandoned_andForwardsNothing() {
        Response response = given()
                .redirects().follow(false)
                .cookie(LinkStepUpResource.REQUEST_ID_COOKIE,
                        RecordingStepUpUpstreamTestResource.MATCHED_ID.toString())
                .queryParam("kc_action", "idp_link")
                .queryParam("kc_action_status", "error")
                .when().get("/link/callback")
                .andReturn();

        assertThat(response.statusCode()).isEqualTo(303);
        assertThat(response.getHeader("Location")).contains("stepup=abandoned");
        assertThat(RecordingStepUpUpstreamTestResource.forwardCount()).isZero();
    }

    @Test
    @DisplayName("start clears any outcome an earlier round recorded, so the new round decides its own")
    void start_clearsTheRecordedOutcome() {
        Response response = given()
                .redirects().follow(false)
                .when().get("/link/" + RecordingStepUpUpstreamTestResource.MATCHED_ID)
                .andReturn();

        var outcome = response.getDetailedCookie(LinkStepUpResource.OUTCOME_COOKIE);
        assertThat(outcome).isNotNull();
        assertThat(outcome.getMaxAge()).isZero();
    }

    private Response callbackWithRequestId(String requestId) {
        return given()
                .redirects().follow(false)
                .cookie(LinkStepUpResource.REQUEST_ID_COOKIE, requestId)
                .when().get("/link/callback")
                .andReturn();
    }
}
