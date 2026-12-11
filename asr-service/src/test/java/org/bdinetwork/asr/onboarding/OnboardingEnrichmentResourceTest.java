package org.bdinetwork.asr.onboarding;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import org.bdinetwork.asr.config.Roles;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// Retirement guard for the generic requestor edit `PUT /v1/onboarding-requests/{id}` (the old `enrich` method): D3
/// (COMP-287) moved requestor edits to the per-country provider endpoints (`PUT /v1/onboarding/ctn-{nl,de,be}/{id}`, see
/// the `Ctn*OnboardingProviderTest`s), so the generic PUT no longer exists. An unauthenticated call is still stopped by
/// the authenticated-by-default policy (401); an authenticated requestor reaches routing and gets 405 Method Not
/// Allowed, since `{requestId}` now serves GET only. The admin `POST {id}/enrich` (enrichNow) is a different path and is
/// untouched — covered by the enrichment-run tests.
@QuarkusTest
class OnboardingEnrichmentResourceTest {

    private static final String PATH = "/v1/onboarding-requests";

    private static Map<String, Object> editPayload() {
        var body = new HashMap<String, Object>();
        body.put("legalName", "Acme Logistics International B.V.");
        body.put("applicantName", "Alice Corrected");
        return body;
    }

    @Test
    void retiredGenericPut_withoutToken_returns401() {
        given().contentType(ContentType.JSON).body(editPayload()).when().put(PATH + "/" + UUID.randomUUID()).then()
                .statusCode(401);
    }

    @Test
    @TestSecurity(user = "req", roles = Roles.REQUESTOR)
    void retiredGenericPut_asRequestor_isGone_returns405() {
        given().contentType(ContentType.JSON).body(editPayload()).when().put(PATH + "/" + UUID.randomUUID()).then()
                .statusCode(405);
    }
}
