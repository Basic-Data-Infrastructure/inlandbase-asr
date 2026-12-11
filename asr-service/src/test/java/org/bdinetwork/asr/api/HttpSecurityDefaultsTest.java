package org.bdinetwork.asr.api;

import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;

import io.quarkus.test.junit.QuarkusTest;

/// Tests the service-wide HTTP security posture: everything is authenticated-by-default; the anonymous surface is the
/// explicit permit list (`/hello`, the per-country intake `POST /v1/onboarding/ctn-{cc}` and the intake descriptor `GET
/// /v1/onboarding/intake`) and nothing else. No ADR records this posture yet; it is configured
/// in `application.properties`.
@QuarkusTest
class HttpSecurityDefaultsTest {

    @Test
    void get_unmappedPath_withoutToken_returns401NotLeaking404() {
        given().when().get("/v1/some-future-endpoint").then().statusCode(401);
    }

    @Test
    void get_onboardingCollection_withoutToken_returns401() {
        // the collection has no permit: it falls under the authenticated-by-default policy
        given().when().get("/v1/onboarding-requests").then().statusCode(401);
    }
}
