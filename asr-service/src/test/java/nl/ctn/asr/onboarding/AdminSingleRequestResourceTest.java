package nl.ctn.asr.onboarding;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.common.EmailRequest;
import org.bdinetwork.asr.common.SchemeMint;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.FakeApplicantAccountProvisioner;
import org.bdinetwork.asr.onboarding.FakeEmailProvider;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.OnboardingReads;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import static io.restassured.RestAssured.given;
import static nl.ctn.asr.onboarding.be.dto.CreateBeOnboardingReq.SCHEME_0208;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.bdinetwork.asr.onboarding.OnboardingFixtures.schemeLessHostPortWebsite;
import static org.bdinetwork.asr.onboarding.OnboardingFixtures.schemeLessWebsite;
import static org.hamcrest.Matchers.allOf;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.hamcrest.Matchers.startsWith;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import nl.ctn.asr.onboarding.de.dto.CreateDeOnboardingReq;

/// HTTP-seam tests of the admin single-request endpoints: the request is created through the bulk intake seam, so the
/// applicant is an invited applicant and is mailed the invitation (TDR-CORE-0076), unlike the anonymous `ctn-*` intake.
@QuarkusTest
@Tag("requires-database")
class AdminSingleRequestResourceTest {

    private static final String NL_PATH = "/v1/onboarding-requests/single/ctn-nl";
    private static final String ADMIN_UUID = "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";

    @Inject
    OnboardingReads reads;

    @Inject
    FakeEmailProvider emailProvider;

    @Inject
    FakeApplicantAccountProvisioner accountProvisioner;

    /// The invitation an invited applicant is mailed (TDR-CORE-0076).
    private static final String INVITATION_TEMPLATE = "applicant-invitation.html";

    @Inject
    OnboardingFixtures fixtures;

    private static Map<String, Object> nlBody(String kvk, String email) {
        return Map.of("legalName", "Single Logistics B.V.", "kvkNumber", kvk, "applicantName", "Sam Single",
                "applicantEmail", email);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createNl_asAdmin_returns201AndMailsTheInvitation() {
        var email = "single-admin-origin@single.example";

        var id = given().contentType(ContentType.JSON).body(nlBody("41234563", email)).when().post(NL_PATH).then()
                .statusCode(201).body("id", notNullValue()).extract().path("id").toString();

        var sub = reads.findById(UUID.fromString(id)).applicantUserId;
        assertThat(sub).isNotNull();
        // Sent off the request thread (TDR-CORE-0077), so it is awaited rather than read straight after the 201.
        await().atMost(Duration.ofSeconds(5)).untilAsserted(() -> assertThat(invitationsTo(email)).singleElement()
                .satisfies(invitation -> assertThat((String) invitation.data().get("ctaUrl"))
                        .endsWith("/reset-credentials?request-id=" + id + "&sub=" + sub)));
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createNl_malformedEmail_fails400WithBareFieldName() {
        given().contentType(ContentType.JSON).body(nlBody("41234563", "not-an-email")).when().post(NL_PATH).then()
                .statusCode(400).body("errors.field", hasItem("applicantEmail"))
                .body("errors.field", not(hasItem(startsWith("row["))));
    }

    /// Fails inside the intake seam (not Bean Validation), so the seam's `row[1].identifiers` is reported bare.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createNl_kvkOfActiveParticipant_fails400WithBareIdentifiersField() {
        fixtures.persistActiveParticipantHoldingKvkNumber("71234566");

        given().contentType(ContentType.JSON).body(nlBody("71234566", "active-single@single.example")).when()
                .post(NL_PATH).then().statusCode(400).body("errors.field", hasItem("identifiers"))
                .body("errors.field", not(hasItem(startsWith("row["))));
    }

    /// A Suspended holder is refused as an Active one is, and the refusal names the KvK number as the admin entered it.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createNl_kvkOfSuspendedParticipant_fails400NamingTheKvkNumber() {
        fixtures.persistSuspendedParticipantHoldingKvkNumber("71234558");

        given().contentType(ContentType.JSON).body(nlBody("71234558", "suspended-single@single.example")).when()
                .post(NL_PATH).then().statusCode(400)
                .body("errors.find { it.key == 'onboarding.request.activeParticipantExists' }.message",
                        allOf(containsString("KvK 71234558"), not(containsString("urn:"))));
    }

    /// The admin typed an enterprise number with dots; the refusal names it that way, not as the minted Identifier URI.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createBe_enterpriseNumberOfActiveParticipant_namesTheNumberAsTyped() {
        fixtures.persistActiveParticipantHolding(SchemeMint.defaults().mint(SCHEME_0208, "0456.789.133"));
        var body = Map.of("legalName", "Single Belgium NV", "enterpriseNumber", "0456.789.133", "applicantName",
                "Sam Single", "applicantEmail", "active-single-be@single.example");

        given().contentType(ContentType.JSON).body(body).when().post("/v1/onboarding-requests/single/ctn-be").then()
                .statusCode(400)
                .body("errors.find { it.key == 'onboarding.request.activeParticipantExists' }.params.identifier",
                        equalTo("0456.789.133"))
                .body("errors.find { it.key == 'onboarding.request.activeParticipantExists' }.message",
                        allOf(containsString("0456.789.133"), not(containsString("urn:"))));
    }

    /// A German register number alone identifies nobody: the refusal names the court, register type and number the
    /// admin chose, not the EUID minted from them.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createDe_registerEntryOfActiveParticipant_namesCourtTypeAndNumber() {
        fixtures.persistActiveParticipantHolding(CreateDeOnboardingReq.euid("München", "HRB", "77123"));
        var body = Map.of("legalName", "Single Deutschland GmbH", "registerCourt", "München", "registerType", "HRB",
                "registerNumber", "77123", "applicantName", "Sam Single", "applicantEmail",
                "active-single-de@single.example");

        given().contentType(ContentType.JSON).body(body).when().post("/v1/onboarding-requests/single/ctn-de").then()
                .statusCode(400)
                .body("errors.find { it.key == 'onboarding.request.activeParticipantExists' }.params.identifier",
                        equalTo("München HRB 77123"))
                .body("errors.find { it.key == 'onboarding.request.activeParticipantExists' }.message",
                        allOf(containsString("München HRB 77123"), not(containsString("euid"))));
    }

    /// A Suspended holder of a Belgian enterprise number is refused as an Active one is.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createBe_enterpriseNumberOfSuspendedParticipant_fails400NamingTheNumber() {
        fixtures.persistSuspendedParticipantHolding(SchemeMint.defaults().mint(SCHEME_0208, "0456.789.331"));
        var body = Map.of("legalName", "Single Belgium NV", "enterpriseNumber", "0456.789.331", "applicantName",
                "Sam Single", "applicantEmail", "suspended-single-be@single.example");

        given().contentType(ContentType.JSON).body(body).when().post("/v1/onboarding-requests/single/ctn-be").then()
                .statusCode(400)
                .body("errors.find { it.key == 'onboarding.request.activeParticipantExists' }.message",
                        allOf(containsString("0456.789.331"), not(containsString("urn:"))));
    }

    /// A Suspended holder of a German register entry is refused as an Active one is.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createDe_registerEntryOfSuspendedParticipant_fails400NamingCourtTypeAndNumber() {
        fixtures.persistSuspendedParticipantHolding(CreateDeOnboardingReq.euid("München", "HRB", "77124"));
        var body = Map.of("legalName", "Single Deutschland GmbH", "registerCourt", "München", "registerType", "HRB",
                "registerNumber", "77124", "applicantName", "Sam Single", "applicantEmail",
                "suspended-single-de@single.example");

        given().contentType(ContentType.JSON).body(body).when().post("/v1/onboarding-requests/single/ctn-de").then()
                .statusCode(400)
                .body("errors.find { it.key == 'onboarding.request.activeParticipantExists' }.message",
                        allOf(containsString("München HRB 77124"), not(containsString("euid"))));
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createNl_secondRequestForSameKvk_returns201WithDuplicateWarning() {
        given().contentType(ContentType.JSON).body(nlBody("51234564", "dup-first@single.example")).when()
                .post(NL_PATH).then().statusCode(201);

        given().contentType(ContentType.JSON).body(nlBody("51234564", "dup-second@single.example")).when()
                .post(NL_PATH).then().statusCode(201)
                .body("warning.message",
                        equalTo("An onboarding request for KvK 51234564 is already in progress"))
                .body("warning.key", equalTo("onboarding.request.duplicateInProgress"))
                .body("warning.params.identifier", equalTo("51234564"))
                .body("warning.params", equalTo(Map.of("identifier", "51234564")))
                .body("warning.column", nullValue());
    }

    /// The admin typed an enterprise number with dots; the duplicate warning names it that way, not normalised.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createBe_secondRequestForSameEnterpriseNumber_warningNamesTheNumberAsTyped() {
        var body = Map.of("legalName", "Single Belgium NV", "enterpriseNumber", "0456.789.232", "applicantName",
                "Sam Single", "applicantEmail", "dup-single-be@single.example");
        given().contentType(ContentType.JSON).body(body).when().post("/v1/onboarding-requests/single/ctn-be").then()
                .statusCode(201);

        given().contentType(ContentType.JSON).body(body).when().post("/v1/onboarding-requests/single/ctn-be").then()
                .statusCode(201)
                .body("warning.message", equalTo(
                        "An onboarding request for KBO 0456.789.232 is already in progress"))
                .body("warning.params.identifier", equalTo("0456.789.232"));
    }

    /// A German register number alone identifies nobody: the duplicate warning names the court, register type and
    /// number the admin chose, not the EUID minted from them.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createDe_secondRequestForSameRegisterEntry_warningNamesCourtTypeAndNumber() {
        var body = Map.of("legalName", "Single Deutschland GmbH", "registerCourt", "München", "registerType", "HRB",
                "registerNumber", "77456", "applicantName", "Sam Single", "applicantEmail",
                "dup-single-de@single.example");
        given().contentType(ContentType.JSON).body(body).when().post("/v1/onboarding-requests/single/ctn-de").then()
                .statusCode(201);

        given().contentType(ContentType.JSON).body(body).when().post("/v1/onboarding-requests/single/ctn-de").then()
                .statusCode(201)
                .body("warning.message", equalTo(
                        "An onboarding request for München HRB 77456 is already in progress"))
                .body("warning.params.identifier", equalTo("München HRB 77456"));
    }

    /// The court resolves however it is padded, so the stray spaces around it must not reach the warning either.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createDe_paddedRegisterCourt_warningNamesTheTrimmedEntry() {
        var body = new HashMap<String, Object>(Map.of("legalName", "Padded Deutschland GmbH", "registerCourt",
                "München", "registerType", "HRB", "registerNumber", "77457", "applicantName", "Sam Single",
                "applicantEmail", "dup-padded-de@single.example"));
        given().contentType(ContentType.JSON).body(body).when().post("/v1/onboarding-requests/single/ctn-de").then()
                .statusCode(201);
        body.put("registerCourt", "  München ");

        given().contentType(ContentType.JSON).body(body).when().post("/v1/onboarding-requests/single/ctn-de").then()
                .statusCode(201)
                .body("warning.params.identifier", equalTo("München HRB 77457"))
                .body("warning.message", equalTo(
                        "An onboarding request for München HRB 77457 is already in progress"));
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createNl_firstRequestForKvk_returns201WithoutWarning() {
        given().contentType(ContentType.JSON).body(nlBody("61234565", "no-dup@single.example")).when().post(NL_PATH)
                .then().statusCode(201).body("warning", nullValue());
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    void createNl_withoutAdminRole_forbidden403() {
        given().contentType(ContentType.JSON).body(nlBody("41234563", "x@single.example")).when().post(NL_PATH).then()
                .statusCode(403);
    }

    @Test
    void createNl_anonymous_unauthorized401() {
        given().contentType(ContentType.JSON).body(nlBody("41234563", "x@single.example")).when().post(NL_PATH).then()
                .statusCode(401);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createBe_asAdmin_returns201AndMailsTheInvitation() {
        var email = "single-be@single.example";

        given().contentType(ContentType.JSON)
                .body(Map.of("legalName", "Single Belgium NV", "enterpriseNumber", "0987.654.394", "applicantName",
                        "Bea Single", "applicantEmail", email))
                .when().post("/v1/onboarding-requests/single/ctn-be").then().statusCode(201);

        await().atMost(Duration.ofSeconds(5)).untilAsserted(() -> assertThat(invitationsTo(email)).hasSize(1));
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createNl_withoutLocale_mintsAccountWithoutLocaleAndMailsInDutch() {
        var email = "single-nolocale@single.example";

        var id = given().contentType(ContentType.JSON).body(nlBody("41234563", email)).when().post(NL_PATH).then()
                .statusCode(201).extract().path("id").toString();

        var sub = reads.findById(UUID.fromString(id)).applicantUserId;
        assertThat(sub).isNotNull();
        assertThat(accountProvisioner.getLocale(sub)).isEmpty();
        await().atMost(Duration.ofSeconds(5)).untilAsserted(() -> assertThat(invitationsTo(email)).singleElement()
                .satisfies(invitation -> assertThat(invitation.locale()).isEqualTo(Locale.forLanguageTag("nl"))));
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    void createBe_withoutAdminRole_forbidden403() {
        given().contentType(ContentType.JSON).body(Map.of("legalName", "x")).when()
                .post("/v1/onboarding-requests/single/ctn-be").then().statusCode(403);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createDe_asAdmin_returns201AndMailsTheInvitation() {
        var email = "single-de@single.example";

        given().contentType(ContentType.JSON)
                .body(Map.of("legalName", "Single Deutschland GmbH", "registerCourt", "München", "registerType",
                        "HRB", "registerNumber", "90817", "applicantName", "Dieter Single", "applicantEmail", email))
                .when().post("/v1/onboarding-requests/single/ctn-de").then().statusCode(201);

        await().atMost(Duration.ofSeconds(5)).untilAsserted(() -> assertThat(invitationsTo(email)).hasSize(1));
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    void createDe_withoutAdminRole_forbidden403() {
        given().contentType(ContentType.JSON).body(Map.of("legalName", "x")).when()
                .post("/v1/onboarding-requests/single/ctn-de").then().statusCode(403);
    }

    /// The acting admin is derived through `RequestorActor`: a UUID principal is that UUID, recorded as `createdBy`.
    @Test
    @TestSecurity(user = ADMIN_UUID, roles = Roles.ASSOCIATION_ADMIN)
    void createNl_uuidPrincipal_stampsThatUuidAsCreatedBy() {
        var id = given().contentType(ContentType.JSON).body(nlBody("81234561", "actor-uuid@single.example")).when()
                .post(NL_PATH).then().statusCode(201).extract().path("id").toString();

        assertThat(reads.findById(UUID.fromString(id)).createdBy).isEqualTo(UUID.fromString(ADMIN_UUID));
    }

    /// A principal that is not a UUID (a test identity) is recorded as the UUID hashed from its name.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createNl_nonUuidPrincipal_stampsNameBasedUuidAsCreatedBy() {
        var id = given().contentType(ContentType.JSON).body(nlBody("81234574", "actor-name@single.example")).when()
                .post(NL_PATH).then().statusCode(201).extract().path("id").toString();

        assertThat(reads.findById(UUID.fromString(id)).createdBy)
                .isEqualTo(UUID.nameUUIDFromBytes("anneke".getBytes(StandardCharsets.UTF_8)));
    }

    /// The invitations mailed to `email`, in send order.
    private List<EmailRequest> invitationsTo(String email) {
        return emailProvider.sentTo(email).stream()
                .filter(request -> request.templateId().equals(INVITATION_TEMPLATE)).toList();
    }

    private static final Map<String, Map<String, Object>> COUNTRY_BODIES = Map.of(
            "ctn-nl", Map.of("legalName", "Single Logistics B.V.", "kvkNumber", "91234568", "applicantEmail",
                    "no-name-nl@single.example"),
            "ctn-be", Map.of("legalName", "Single Belgium NV", "enterpriseNumber", "0987.654.394", "applicantEmail",
                    "no-name-be@single.example"),
            "ctn-de", Map.of("legalName", "Single Deutschland GmbH", "registerCourt", "München", "registerType", "HRB",
                    "registerNumber", "90818", "applicantEmail", "no-name-de@single.example"));

    /// Unlike the anonymous intake, the admin endpoint takes the applicant name from the body and requires it.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_withoutApplicantName_fails400WithNotBlankKey_forEachCountry() {
        COUNTRY_BODIES.forEach((country, body) -> given().contentType(ContentType.JSON).body(body).when()
                .post("/v1/onboarding-requests/single/" + country).then().statusCode(400)
                .body("errors.key", hasItem("onboarding.validation.applicantName.notBlank")));
    }

    /// A website with a scheme other than http or https is refused on create (400) with the translated website key, for
    /// every intake country: a stored `javascript:` or `data:` value would become a script link once rendered.
    @ParameterizedTest
    @ValueSource(strings = { "javascript:alert(1)", "data:text/html,x", "vbscript:msgbox(1)", "ftp://example.com" })
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_websiteNotAnAbsoluteHttpUrl_fails400WithWebsiteUrlKey_forEachCountry(String website) {
        COUNTRY_BODIES.forEach((country, fields) -> {
            var body = new HashMap<String, Object>(fields);
            body.put("applicantName", "Sam Single");
            body.put("website", website);
            given().contentType(ContentType.JSON).body(body).when().post("/v1/onboarding-requests/single/" + country)
                    .then().statusCode(400).body("errors.key", hasItem("onboarding.validation.website.url"));
        });
    }

    /// A website typed without a scheme is completed with `https://` on create, for every intake country, and stored
    /// that way. The create response carries only the id and any duplicate warning, so the stored request is read.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_websiteWithoutScheme_storesItCompletedWithHttps_forEachCountry() {
        COUNTRY_BODIES.forEach((country, fields) -> {
            var body = new HashMap<String, Object>(fields);
            body.put("applicantName", "Sam Single");
            body.put("applicantEmail", "website-" + country + "@single.example");
            body.put("website", "www.example.nl");

            var id = given().contentType(ContentType.JSON).body(body).when()
                    .post("/v1/onboarding-requests/single/" + country).then().statusCode(201).extract().path("id")
                    .toString();

            assertThat(reads.findById(UUID.fromString(id)).website).isEqualTo("https://www.example.nl");
            given().when().get("/v1/onboarding-requests/" + id).then().statusCode(200)
                    .body("website", is("https://www.example.nl"));
        });
    }

    /// A website typed as a host and port without a scheme is completed with `https://` on create, for every intake
    /// country, stored that way and read back that way.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_hostAndPortWithoutScheme_storesItCompletedWithHttps_forEachCountry() {
        COUNTRY_BODIES.forEach((country, fields) -> {
            var body = new HashMap<String, Object>(fields);
            body.put("applicantName", "Sam Single");
            body.put("applicantEmail", "website-port-" + country + "-" + UUID.randomUUID() + "@single.example");
            body.put("website", "www.example.nl:8080");

            var id = given().contentType(ContentType.JSON).body(body).when()
                    .post("/v1/onboarding-requests/single/" + country).then().statusCode(201).extract().path("id")
                    .toString();

            assertThat(reads.findById(UUID.fromString(id)).website).isEqualTo("https://www.example.nl:8080");
            given().when().get("/v1/onboarding-requests/" + id).then().statusCode(200)
                    .body("website", is("https://www.example.nl:8080"));
        });
    }

    /// A scheme-less host-and-port website is capped as stored, like any other completed website: one whose
    /// `https://`-completed form is longer than 255 characters is refused (400) with the website size key, for every
    /// intake country, and nothing is stored.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_hostAndPortWebsiteCompletedPastTheCap_fails400WithWebsiteSizeKeyAndStoresNothing_forEachCountry() {
        COUNTRY_BODIES.forEach((country, fields) -> {
            var email = "website-port-248-" + country + "-" + UUID.randomUUID() + "@single.example";
            var body = new HashMap<String, Object>(fields);
            body.put("applicantName", "Sam Single");
            body.put("applicantEmail", email);
            body.put("website", schemeLessHostPortWebsite(248));

            given().contentType(ContentType.JSON).body(body).when().post("/v1/onboarding-requests/single/" + country)
                    .then().statusCode(400).body("errors.key", hasItem("onboarding.validation.website.size"))
                    .body("errors.field", hasItem("website"));

            assertThat(fixtures.countRequestsFiledBy(email)).as(country).isZero();
        });
    }

    /// The 255-character website cap judges the website as stored, for every intake country: a scheme-less website
    /// whose `https://`-completed form is longer is refused (400) with the website size key, and nothing is stored.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_schemeLessWebsiteCompletedPastTheCap_fails400WithWebsiteSizeKeyAndStoresNothing_forEachCountry() {
        COUNTRY_BODIES.forEach((country, fields) -> {
            var email = "website-250-" + country + "-" + UUID.randomUUID() + "@single.example";
            var body = new HashMap<String, Object>(fields);
            body.put("applicantName", "Sam Single");
            body.put("applicantEmail", email);
            body.put("website", schemeLessWebsite(250));

            given().contentType(ContentType.JSON).body(body).when().post("/v1/onboarding-requests/single/" + country)
                    .then().statusCode(400).body("errors.key", hasItem("onboarding.validation.website.size"))
                    .body("errors.field", hasItem("website"))
                    .body("errors.find { it.key == 'onboarding.validation.website.size' }.params.max", equalTo("255"));

            assertThat(fixtures.countRequestsFiledBy(email)).as(country).isZero();
        });
    }

    /// A scheme-less website whose completed form is exactly 255 characters is accepted on create, for every intake
    /// country, and stored completed.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_schemeLessWebsiteCompletedToExactlyTheCap_storesItCompleted_forEachCountry() {
        COUNTRY_BODIES.forEach((country, fields) -> {
            var body = new HashMap<String, Object>(fields);
            body.put("applicantName", "Sam Single");
            body.put("applicantEmail", "website-247-" + country + "-" + UUID.randomUUID() + "@single.example");
            body.put("website", schemeLessWebsite(247));

            var id = given().contentType(ContentType.JSON).body(body).when()
                    .post("/v1/onboarding-requests/single/" + country).then().statusCode(201).extract().path("id")
                    .toString();

            assertThat(reads.findById(UUID.fromString(id)).website).isEqualTo("https://" + schemeLessWebsite(247));
        });
    }

    /// A locale the portals do not offer is refused on the signed-in intake (400) for every country, before an account
    /// is provisioned with it.
    @ParameterizedTest
    @ValueSource(strings = { "fr", "en-US", "<script>", "" })
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void create_unsupportedLocale_fails400WithLocaleKey_forEachCountry(String locale) {
        COUNTRY_BODIES.forEach((country, fields) -> {
            var body = new HashMap<String, Object>(fields);
            body.put("applicantName", "Sam Single");
            body.put("locale", locale);
            given().contentType(ContentType.JSON).body(body).when().post("/v1/onboarding-requests/single/" + country)
                    .then().statusCode(400).body("errors.key", hasItem("common.validation.locale.supported"));
        });
    }

    /// Every tag the portals send — full and bare — is accepted on the signed-in intake.
    @ParameterizedTest
    @CsvSource({ "en-GB, 94465601", "nl-NL, 94465602", "de-DE, 94465603", "en, 94465604", "nl, 94465605",
            "de, 94465606" })
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createNl_supportedLocale_returns201(String locale, String kvkNumber) {
        var body = new HashMap<String, Object>(nlBody(kvkNumber, "locale-" + kvkNumber + "@single.example"));
        body.put("locale", locale);
        given().contentType(ContentType.JSON).body(body).when().post(NL_PATH).then().statusCode(201);
    }

    /// The address, representative and website fields an anonymous intake ignores are stored when an admin
    /// supplies them.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createNl_withRepresentativeAndWebsite_persistsThem() {
        var body = new HashMap<String, Object>(nlBody("92234567", "role-phone@single.example"));
        body.put("representativeRole", "Director");
        body.put("representativePhone", "+31 6 1234 5678");
        body.put("website", "https://single.example");

        var id = given().contentType(ContentType.JSON).body(body).when().post(NL_PATH).then().statusCode(201)
                .extract().path("id").toString();

        var stored = reads.findById(UUID.fromString(id));
        assertThat(stored.representativeRole).isEqualTo("Director");
        assertThat(stored.representativePhone).isEqualTo("+31 6 1234 5678");
        assertThat(stored.website).isEqualTo("https://single.example");
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void createNl_invalidCountryCode_fails400() {
        var body = new HashMap<String, Object>(nlBody("93234566", "bad-country@single.example"));
        body.put("countryCode", "ZZ");

        given().contentType(ContentType.JSON).body(body).when().post(NL_PATH).then().statusCode(400)
                .body("errors.field", hasItem("countryCode"));
    }
}
