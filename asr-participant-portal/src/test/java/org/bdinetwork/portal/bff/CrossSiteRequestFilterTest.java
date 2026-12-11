package org.bdinetwork.portal.bff;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.not;

import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.specification.RequestSpecification;

/// The BFF refuses a state-changing request that a page on another host could have sent with the victim's session
/// cookie attached. `SameSite` does not cover a sibling `*.inlandbase.com` host — same site — so the BFF demands that
/// the request either comes from its own configured origin or carries the SPA's `X-Requested-With` marker, which a
/// cross-site HTML form cannot set.
///
/// The recording upstream echoes the method it received, so an answer containing `method=` proves the request was
/// relayed; a 403 carrying the BFF's own `cross-site-request` problem proves it never left the BFF.
@QuarkusTest
@QuarkusTestResource(value = RecordingUpstreamTestResource.class, restrictToAnnotatedClass = true)
@TestSecurity(user = "arda", roles = "requestor")
class CrossSiteRequestFilterTest {

    /// `%test.portal.allowed-origins` in application.properties.
    private static final String OWN_ORIGIN = "https://asr.test.inlandbase.com";
    private static final String SIBLING_ORIGIN = "https://evil.inlandbase.com";

    private static final String PROBLEM_JSON = "application/problem+json";
    private static final String CROSS_SITE_PROBLEM = "urn:asr:problem:cross-site-request";

    private static final String EHERKENNING_START = "/api/v1/onboarding-requests/abc/eherkenning/start";
    private static final String DOCUMENT_UPLOAD = "/api/v1/onboarding-requests/abc/documents";

    @Test
    @DisplayName("an eHerkenning start from a sibling host without the SPA marker is refused before it is relayed")
    void eherkenningStart_fromSiblingOrigin_withoutMarker_isForbidden() {
        given().header("Origin", SIBLING_ORIGIN)
                .when().post(EHERKENNING_START)
                .then().statusCode(403).contentType(PROBLEM_JSON).body("type", equalTo(CROSS_SITE_PROBLEM));
    }

    @Test
    @DisplayName("a document upload from a sibling host without the SPA marker is refused before it is relayed")
    void documentUpload_fromSiblingOrigin_withoutMarker_isForbidden() {
        upload().header("Origin", SIBLING_ORIGIN)
                .when().post(DOCUMENT_UPLOAD)
                .then().statusCode(403).contentType(PROBLEM_JSON).body("type", equalTo(CROSS_SITE_PROBLEM));
    }

    @Test
    @DisplayName("the SPA marker admits an eHerkenning start and a document upload whatever the Origin")
    void spaMarker_admitsTheRequest() {
        given().header("Origin", SIBLING_ORIGIN).header("X-Requested-With", "JavaScript")
                .when().post(EHERKENNING_START)
                .then().statusCode(200).body(containsString("method=POST"));
        upload().header("X-Requested-With", "JavaScript")
                .when().post(DOCUMENT_UPLOAD)
                .then().statusCode(200).body(containsString("method=POST"));
    }

    @Test
    @DisplayName("the portal's own Origin admits a request without the marker")
    void ownOrigin_admitsTheRequest() {
        given().header("Origin", OWN_ORIGIN)
                .when().post(EHERKENNING_START)
                .then().statusCode(200).body(containsString("method=POST"));
    }

    @Test
    @DisplayName("without an Origin, the Referer decides: the portal's own page admits, a sibling host's is refused")
    void referer_standsInForAnAbsentOrigin() {
        given().header("Referer", OWN_ORIGIN + "/my-requests/abc")
                .when().post(EHERKENNING_START)
                .then().statusCode(200).body(containsString("method=POST"));
        given().header("Referer", SIBLING_ORIGIN + "/page")
                .when().post(EHERKENNING_START)
                .then().statusCode(403);
    }

    @Test
    @DisplayName("a request naming neither an origin nor the marker is refused")
    void noOriginNoRefererNoMarker_isForbidden() {
        given().when().post(EHERKENNING_START).then().statusCode(403);
    }

    @Test
    @DisplayName("PUT and DELETE from a sibling host are refused like POST")
    void putAndDelete_fromSiblingOrigin_areForbidden() {
        given().header("Origin", SIBLING_ORIGIN).contentType("text/plain").body("de")
                .when().put("/api/v1/me/locale")
                .then().statusCode(403);
        given().header("Origin", SIBLING_ORIGIN)
                .when().delete("/api/v1/systems/abc")
                .then().statusCode(403);
    }

    @Test
    @DisplayName("GET, HEAD and OPTIONS from a sibling host are not the filter's business")
    void safeMethods_fromSiblingOrigin_areUnaffected() {
        given().header("Origin", SIBLING_ORIGIN)
                .when().get("/api/v1/onboarding-requests")
                .then().statusCode(200).body(containsString("method=GET"));
        given().header("Origin", SIBLING_ORIGIN)
                .when().head("/api/v1/onboarding-requests")
                .then().statusCode(not(403));
        given().header("Origin", SIBLING_ORIGIN)
                .when().options("/api/v1/onboarding-requests")
                .then().statusCode(not(403));
    }

    private static RequestSpecification upload() {
        return given().multiPart("file", "kvk-extract.pdf", "%PDF-1.7".getBytes(), "application/pdf");
    }
}
