package org.bdinetwork.asr.onboarding;

import java.net.URL;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.allOf;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;

import io.quarkus.test.common.http.TestHTTPResource;
import io.quarkus.test.junit.QuarkusTest;

@QuarkusTest
class OnboardingRequestOpenApiTest {

    /// OpenAPI is served from the management interface (`quarkus.smallrye-openapi.management.enabled`), not the
    /// business port, and the management test port is OS-assigned, so the URL is resolved at runtime rather than naming
    /// a port literal.
    @TestHTTPResource(value = "/openapi", management = true)
    // the Quarkus test framework populates this field by reflection before each test; NullAway doesn't
    // recognize @TestHTTPResource as an initializer annotation the way it does @Inject
    @SuppressWarnings("NullAway.Init")
    URL openApiUrl;

    @Test
    void openApi_describesBackOfficeReadOperations() {
        given().accept("application/json").when().get(openApiUrl).then().statusCode(200)
                .body(containsString("/v1/onboarding-requests"))
                .body(containsString("/v1/onboarding-requests/{requestId}"));
    }

    @Test
    void openApi_describesProviderIntakeAndLookupDispatch() {
        given().accept("application/json").when().get(openApiUrl).then().statusCode(200)
                .body(containsString("/v1/onboarding/ctn-nl")).body(containsString("/v1/onboarding/ctn-de"))
                .body(containsString("/v1/onboarding/ctn-be")).body(containsString("/v1/onboarding/intake"))
                .body(containsString("/v1/onboarding/edit"));
    }

    @Test
    void openApi_documentsListUnboundedLimitation() {
        given().accept("application/json").when().get(openApiUrl).then().statusCode(200)
                // the list operation's description must flag the deferred-pagination limitation
                .body(containsString("Unbounded"));
    }

    /// COMP-866/878: country knowledge is published on the country's own operation. Asserted against the served
    /// document rather than the annotation, which has already drifted from it once.
    @Test
    void openApi_ctnDeIntakeOperation_carriesAConcreteFieldOptionsExample() {
        given().accept("application/json").when().get(openApiUrl).then().statusCode(200)
                .body("paths.'/v1/onboarding/ctn-de'.post.description",
                        allOf(containsString("fieldOptions"), containsString("registerCourt"),
                                containsString("Amtsgericht München")));
    }

    /// COMP-866/878: the mirror of the test above. The dispatching lookup describes the shape of `fieldOptions` and
    /// borrows no country's vocabulary — no register-court field key, no German court-type word, no court name. It does
    /// name the ISO country codes it dispatches on, which is the endpoint's own subject rather than a country's
    /// vocabulary, so those are not asserted against.
    @Test
    void openApi_intakeLookupOperation_namesNoCountrysVocabulary() {
        given().accept("application/json").when().get(openApiUrl).then().statusCode(200)
                .body("paths.'/v1/onboarding/intake'.get.description",
                        allOf(containsString("fixed option sets"), not(containsString("registerCourt")),
                                not(containsString("Amtsgericht")), not(containsString("Registergericht")),
                                not(containsString("München"))));
    }

    /// COMP-414: `createdAt` is a DTO-only extension of `OnboardingReqResp` (MetaEntity's existing non-null
    /// `created_at`), so the generated contract — and the frontend types it drives — must declare it.
    @Test
    void openApi_onboardingReqRespSchema_declaresCreatedAt() {
        given().accept("application/json").when().get(openApiUrl).then().statusCode(200)
                .body("components.schemas.OnboardingReqResp.properties.createdAt", notNullValue());
    }

    /// The eight admin assessments take a mandatory body whose `reason` is required, so a generated client cannot
    /// omit it.
    @Test
    void openApi_adminAssessments_requireABodyWithAReason() {
        var operations = new String[] {
                "/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/verify",
                "/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/reject",
                "/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/approve",
                "/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/reject",
                "/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/expire",
                "/v1/onboarding-requests/{requestId}/checks/{checkId}/judgement/expire",
                "/v1/onboarding-requests/{requestId}/decisions/{decisionId}/verify",
                "/v1/onboarding-requests/{requestId}/decisions/{decisionId}/reject" };
        var spec = given().accept("application/json").when().get(openApiUrl).then().statusCode(200).extract().body()
                .jsonPath();
        for (var operation : operations) {
            var post = "paths.'" + operation + "'.post.requestBody";
            assertThat(spec.getBoolean(post + ".required")).as(operation).isTrue();
            assertThat(spec.getString(post + ".content.'application/json'.schema.$ref")).as(operation)
                    .endsWith("/DecisionAnswerReq");
        }
        assertThat(spec.getList("components.schemas.DecisionAnswerReq.required", String.class))
                .containsExactly("reason");
    }

    /// COMP-527: `overdueThresholdDaysByStatus` is a new field on the hand-maintained OpenAPI snapshot
    /// (bdi-core/portal-shared/openapi/openapi.json) — this keeps the generated schema and that snapshot in agreement.
    @Test
    void openApi_onboardingSettingsRespSchema_declaresOverdueThresholdDaysByStatus() {
        given().accept("application/json").when().get(openApiUrl).then().statusCode(200)
                .body("components.schemas.OnboardingSettingsResp.properties.overdueThresholdDaysByStatus",
                        notNullValue());
    }

    /// The anonymous intake bodies list exactly the legal name, the country's identifier field(s), the applicant email
    /// and the locale: no applicant name, address, representative or website field is accepted.
    @Test
    void openApi_anonymousIntakeBodies_listExactlyTheNarrowedFields() {
        var doc = given().accept("application/json").when().get(openApiUrl).then().statusCode(200).extract()
                .jsonPath();
        var expected = Map.of("ctn-nl", Set.of("legalName", "kvkNumber", "applicantEmail", "locale"), "ctn-be",
                Set.of("legalName", "enterpriseNumber", "applicantEmail", "locale"), "ctn-de",
                Set.of("legalName", "registerCourt", "registerType", "registerNumber", "applicantEmail", "locale"));
        expected.forEach((country, fields) -> {
            String ref = doc
                    .getString("paths.'/v1/onboarding/" + country
                            + "'.post.requestBody.content.'application/json'.schema.'$ref'");
            var schemaName = ref.substring(ref.lastIndexOf('/') + 1);
            Map<String, Object> properties = doc.getMap("components.schemas." + schemaName + ".properties");
            assertThat(properties.keySet()).as(country).isEqualTo(fields);
        });
    }
}
