package org.bdinetwork.asr.onboarding;

import java.util.List;

import org.bdinetwork.asr.config.Roles;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static io.restassured.RestAssured.when;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.anEmptyMap;
import static org.hamcrest.Matchers.emptyString;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.hasItems;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.startsWith;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import nl.ctn.asr.onboarding.BrisCourtCodes;

/// Tests the two country-dispatching route lookups of
/// [org.bdinetwork.asr.onboarding.rest.OnboardingUrlResource] (D1/COMP-285): the anonymous `GET /v1/onboarding/intake`
/// returns the first supporting provider's intake `entryUrl`, and the requestor-guarded `GET /v1/onboarding/edit`
/// returns its `editUrl`. Both come back as data — routes relative to the frontend's base URL, opaque hrefs only the
/// frontend resolves.
@QuarkusTest
class OnboardingUrlResourceTest {

    private static final String INTAKE_PATH = "/v1/onboarding/intake";

    /// Derived, not restated: the whole table must reach the wire. The court total's one authoritative literal lives in
    /// `BrisCourtCodesTest`, which is where a truncated or doubled table is caught.
    private static final int GERMAN_COURT_COUNT = BrisCourtCodes.courtNames().size();

    /// Where the DE wizard's court list hangs in the descriptor: the option set of its `registerCourt` intake field.
    private static final String COURT_OPTIONS = "fieldOptions.registerCourt";
    private static final String EDIT_PATH = "/v1/onboarding/edit";

    @Test
    void intake_countryNl_returnsCtnNlEntryUrl() {
        given().queryParam("country", "NL").when().get(INTAKE_PATH).then().statusCode(200).body("entryUrl",
                is("/register/nl"));
    }

    @Test
    void intake_withoutCountryParam_defaultsToNl() {
        when().get(INTAKE_PATH).then().statusCode(200).body("entryUrl", is("/register/nl"));
    }

    @Test
    void intake_countryDe_returnsCtnDeEntryUrl() {
        given().queryParam("country", "DE").when().get(INTAKE_PATH).then().statusCode(200).body("entryUrl",
                is("/register/de"));
    }

    @Test
    void intake_countryBe_returnsCtnBeEntryUrl() {
        given().queryParam("country", "BE").when().get(INTAKE_PATH).then().statusCode(200).body("entryUrl",
                is("/register/be"));
    }

    /// The register page renders its court picker from this anonymous descriptor, so the whole closed list travels in
    /// one response with no token and nothing hand-copied into the frontend.
    @Test
    void intake_countryDe_returnsEveryRegisterCourtWithAPrefixedLabel() {
        given().queryParam("country", "DE").when().get(INTAKE_PATH).then().statusCode(200)
                .body(COURT_OPTIONS, hasSize(GERMAN_COURT_COUNT))
                .body(COURT_OPTIONS + ".value", hasItems("München", "Köln", "Düsseldorf"))
                .body(COURT_OPTIONS + ".value", everyItem(not(emptyString())))
                .body(COURT_OPTIONS + ".label", hasItems("Amtsgericht München", "Amtsgericht Köln"))
                .body(COURT_OPTIONS + ".label", everyItem(startsWith("Amtsgericht ")));
    }

    /// A picker that reordered between requests would move the applicant's selection under them. The umlaut pairs pin
    /// German collation: the court table's own order is code-point order, which files every umlaut name after "z".
    @Test
    void intake_countryDe_courtOrderIsStableAndGermanCollated() {
        List<String> firstCall = courtLabels();
        List<String> secondCall = courtLabels();

        assertThat(firstCall).isEqualTo(secondCall);
        assertThat(firstCall.indexOf("Amtsgericht Mönchengladbach"))
                .isLessThan(firstCall.indexOf("Amtsgericht Montabaur"));
        assertThat(firstCall.indexOf("Amtsgericht München")).isLessThan(firstCall.indexOf("Amtsgericht Münster"));
    }

    /// A country whose intake has no fixed-option field answers with an empty set rather than a null one, so the
    /// frontend reads one shape everywhere; the entryUrl is untouched.
    @Test
    void intake_countryNl_returnsNoFieldOptions() {
        given().queryParam("country", "NL").when().get(INTAKE_PATH).then().statusCode(200)
                .body("entryUrl", is("/register/nl")).body("fieldOptions", anEmptyMap());
    }

    @Test
    void intake_countryBe_returnsNoFieldOptions() {
        given().queryParam("country", "BE").when().get(INTAKE_PATH).then().statusCode(200)
                .body("entryUrl", is("/register/be")).body("fieldOptions", anEmptyMap());
    }

    @Test
    void intake_lowercaseCountry_dispatchesCaseInsensitively() {
        given().queryParam("country", "de").when().get(INTAKE_PATH).then().statusCode(200).body("entryUrl",
                is("/register/de"));
    }

    @Test
    void intake_unknownCountry_returns404ProblemDetail() {
        given().queryParam("country", "XX").when().get(INTAKE_PATH).then().statusCode(404).body("status", is(404));
    }

    /// Reads the DE court labels off a fresh anonymous descriptor call.
    private static List<String> courtLabels() {
        return given().queryParam("country", "DE").when().get(INTAKE_PATH).then().statusCode(200).extract()
                .path(COURT_OPTIONS + ".label");
    }

    @Test
    void edit_withoutToken_returns401_unauthorized() {
        given().queryParam("country", "NL").when().get(EDIT_PATH).then().statusCode(401);
    }

    @Test
    @TestSecurity(user = "req", roles = Roles.REQUESTOR)
    void edit_asRequestor_returns200_ok() {
        given().queryParam("country", "NL").when().get(EDIT_PATH).then().statusCode(200).body("editUrl",
                is("/my-requests/apply"));
    }

    @Test
    @TestSecurity(user = "req", roles = Roles.REQUESTOR)
    void edit_withoutCountryParam_defaultsToNl() {
        when().get(EDIT_PATH).then().statusCode(200).body("editUrl", is("/my-requests/apply"));
    }

    @Test
    @TestSecurity(user = "req", roles = Roles.REQUESTOR)
    void edit_unknownCountry_returns404ProblemDetail() {
        given().queryParam("country", "XX").when().get(EDIT_PATH).then().statusCode(404).body("status", is(404));
    }

    /// The edit lookup is requestor-scoped: an admin-only caller (no requestor role) is refused, symmetric to the other
    /// requestor endpoints.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void edit_asNonRequestor_returns403_forbidden() {
        given().queryParam("country", "NL").when().get(EDIT_PATH).then().statusCode(403);
    }
}
