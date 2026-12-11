package org.bdinetwork.asradminportal;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.equalTo;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// The admin portal runs the participant portal's cross-site check (`CrossSiteRequestFilter`, tested there in full)
/// against its own configured origin. The `%test` upstream refuses every connection, so a request the check admits
/// answers 502 from the relay, and one it refuses answers 403 — the check's own `cross-site-request` problem — without
/// reaching the relay at all.
@QuarkusTest
@TestSecurity(user = "arda", roles = "association-admin")
class AdminCrossSiteRequestTest {

    /// `%test.portal.allowed-origins` in application.properties.
    private static final String OWN_ORIGIN = "https://asr-admin.test.inlandbase.com";
    private static final String SIBLING_ORIGIN = "https://evil.inlandbase.com";

    private static final String BULK_IMPORT_UPLOAD = "/api/v1/onboarding-requests/import";
    private static final String SYSTEM = "/api/v1/systems/abc";

    @Test
    @DisplayName("a bulk-import upload and a DELETE from a sibling host without the SPA marker are refused")
    void siblingOrigin_withoutMarker_isForbidden() {
        given().header("Origin", SIBLING_ORIGIN)
                .multiPart("file", "import.xlsx", new byte[] { 1 }, "application/octet-stream")
                .when().post(BULK_IMPORT_UPLOAD)
                .then().statusCode(403).contentType("application/problem+json")
                .body("type", equalTo("urn:asr:problem:cross-site-request"));
        given().header("Origin", SIBLING_ORIGIN)
                .when().delete(SYSTEM)
                .then().statusCode(403);
    }

    @Test
    @DisplayName("the SPA marker, or the admin portal's own origin, lets a POST and a DELETE through to the relay")
    void markerOrOwnOrigin_reachesTheRelay() {
        given().header("X-Requested-With", "JavaScript")
                .multiPart("file", "import.xlsx", new byte[] { 1 }, "application/octet-stream")
                .when().post(BULK_IMPORT_UPLOAD)
                .then().statusCode(502);
        given().header("Origin", OWN_ORIGIN)
                .when().delete(SYSTEM)
                .then().statusCode(502);
    }

    @Test
    @DisplayName("the participant portal's origin is not the admin portal's")
    void participantPortalOrigin_isForbidden() {
        given().header("Origin", "https://asr.test.inlandbase.com")
                .when().delete(SYSTEM)
                .then().statusCode(403);
    }
}
