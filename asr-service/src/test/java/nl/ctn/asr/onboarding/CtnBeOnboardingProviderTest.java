package nl.ctn.asr.onboarding;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.asr.participant.entity.Participant;
import org.bdinetwork.asr.participant.internal.persistence.ParticipantRepository;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.asr.onboarding.OnboardingFixtures.schemeLessWebsite;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.matchesPattern;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// Tests the CTN BE intake endpoint owned by [CtnBeOnboardingProvider]: anonymous POST, 201 + `Location` + `{request,
/// continueUrl}` wrapper, that the Belgian enterprise number is minted into a `urn:iso6523:0208:<digits>` Identifier
/// URI, and that validation/duplicate rules hold. Exhaustive validation shapes are covered once in
/// [CtnNlOnboardingProviderTest]; intake rules at the service interface in
/// [org.bdinetwork.asr.onboarding.OnboardingRequestServiceTest].
@QuarkusTest
class CtnBeOnboardingProviderTest {

    private static final String PATH = "/v1/onboarding/ctn-be";

    private static Map<String, Object> validPayload(String enterpriseNumber) {
        var body = new HashMap<String, Object>();
        body.put("legalName", "Vlaanderen Logistiek BV");
        body.put("enterpriseNumber", enterpriseNumber);
        body.put("applicantEmail", "bram@vlaanderen.example");
        return body;
    }

    /// Anonymous intake: the BE path needs its OWN permit block — Quarkus most-specific-path matching means the sibling
    /// permits never cover it.
    @Test
    @Tag("requires-database")
    void create_validMinimalPayloadWithoutAuthToken_returns201_ok() {
        given().contentType(ContentType.JSON).body(validPayload("0721456702")).when().post(PATH).then().statusCode(201)
                .header("Location", matchesPattern(".*/v1/onboarding-requests/[0-9a-fA-F-]{36}$"))
                .body("request.id", notNullValue()).body("request.status", is("Created"))
                .body("request.submittedAt", nullValue()).body("request.legalName", is("Vlaanderen Logistiek BV"))
                // stamped server-side by the BE provider; never client-supplied
                .body("request.intakeCountry", is("BE"))
                // edit-page route carrying this request's id (TDR-CORE-0110)
                .body("continueUrl", matchesPattern("/my-requests/apply\\?requestId=[0-9a-fA-F-]{36}"));
    }

    /// The Belgian enterprise number is minted into an ISO 6523 0208 Identifier URI — independently of the Dutch 0106
    /// sibling. Dotted input normalises to bare digits before the URI is built.
    @Test
    @Tag("requires-database")
    void create_dottedEnterpriseNumber_mintsUrn0208_success() {
        given().contentType(ContentType.JSON).body(validPayload("0314.595.843")).when().post(PATH).then()
                .statusCode(201)
                .body("request.identifiers.identifierUri.scheme.value.flatten()", hasItem("urn:iso6523:0208"))
                .body("request.identifiers.identifierUri.value.flatten()", hasItem("0314595843"));
    }

    /// COMP-1157: the primary identifier reads as a prefixed label, not the bare URN, mirroring the NL KvK assertion
    /// in [CtnNlOnboardingProviderTest].
    @Test
    @Tag("requires-database")
    void create_validPayload_rendersKboLabel() {
        given().contentType(ContentType.JSON).body(validPayload("0314.596.041")).when().post(PATH).then()
                .statusCode(201).body("request.identifiers.label.flatten()", hasItem("KBO 0314596041"));
    }

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Inject
    ParticipantRepository participantRepository;

    @Test
    @Tag("requires-database")
    void create_duplicateOpenRequest_returns201_success() {
        given().contentType(ContentType.JSON).body(validPayload("0722456790")).when().post(PATH).then().statusCode(201);

        given().contentType(ContentType.JSON).body(validPayload("0722456790")).when().post(PATH).then().statusCode(201)
                .body("request.warning", matchesPattern(".*already in progress.*"));
    }

    @Test
    @Tag("requires-database")
    void create_activeParticipantExists_returns409_fail() {
        var enterpriseNumber = "0723456781";
        seedParticipantHolding(enterpriseNumber, Participant.Status.Active);

        given().contentType(ContentType.JSON).body(validPayload(enterpriseNumber)).when().post(PATH).then()
                .statusCode(409).body("status", is(409))
                .body("detail", matchesPattern(".*A participant with .*" + enterpriseNumber + ".*"));
    }

    /// A Suspended participant still holds its enterprise number, so a Belgian intake for it is refused as one for an
    /// Active participant's is.
    @Test
    @Tag("requires-database")
    void create_suspendedParticipantExists_returns409_fail() {
        var enterpriseNumber = "0723456880";
        seedParticipantHolding(enterpriseNumber, Participant.Status.Suspended);

        given().contentType(ContentType.JSON).body(validPayload(enterpriseNumber)).when().post(PATH).then()
                .statusCode(409).body("status", is(409))
                .body("detail", is("A participant with KBO " + enterpriseNumber + " already exists"));
    }

    private void seedParticipantHolding(String enterpriseNumber, Participant.Status status) {
        QuarkusTransaction.requiringNew().run(() -> {
            var participant = new Participant();
            participant.status = status;
            participantRepository.persist(participant);

            var identifier = new LegalEntityIdentifier();
            participant.addIdentifier(identifier);
            identifier.identifierUri = new IdentifierUri(new SchemeUri("urn:iso6523:0208"), enterpriseNumber);
            identifierRepository.persist(identifier);
        });
    }

    @Test
    void create_malformedEnterpriseNumber_returns400_fail() {
        given().contentType(ContentType.JSON).body(validPayload("123")).when().post(PATH).then().statusCode(400)
                .body("status", is(400)).body("errors.field", hasItem("enterpriseNumber"));
    }

    /// COMP-560: mirrors [CtnNlOnboardingProviderTest#create_emailWithoutDomain_returns400_fail] for this country's
    /// intake DTO — the constraint lives on the shared `applicantEmail` shape all three country DTOs declare.
    @Test
    void create_emailWithoutDomain_returns400_fail() {
        var body = validPayload("0721456702");
        body.put("applicantEmail", "bram@vlaanderen");
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(400)
                .body("errors.field", hasItem("applicantEmail"));
    }

    /// COMP-663: the accepting counterpart of [#create_emailWithoutDomain_returns400_fail] — a dotted top-level domain
    /// is admitted.
    @Test
    @Tag("requires-database")
    void create_emailWithDomain_returns201_ok() {
        var body = validPayload("0721456801");
        body.put("applicantEmail", "bram@vlaanderen.example.com");
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(201);
    }

    /// Boundary: 128 characters exceeds the shared cap and is rejected. The full boundary pair (127 accepted, 128
    /// rejected) is exercised once against the country-agnostic DTO in CtnNlOnboardingProviderTest.
    @Test
    void create_legalName128Chars_returns400_fail() {
        var body = validPayload("0721456997");
        body.put("legalName", "A".repeat(128));
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(400).body("errors.field",
                hasItem("legalName"));
    }

    // --- Requestor edit PUT (D3/COMP-287) ---

    @Inject
    OnboardingRequestRepository requestRepository;

    private static final SchemeUri SCHEME_0208 = new SchemeUri("urn:iso6523:0208");

    /// Owner edits a Draft BE request and re-mints the enterprise number into the 0208 URI (dots stripped): 204, the
    /// scalar field updated and the identifier re-minted.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-be", roles = Roles.REQUESTOR)
    void edit_asRequestorOwner_returns204_ok() {
        var requestId = seed("0724456772", syntheticSub("owner-be"));

        // A dotted enterprise number unique to THIS test: sibling BE tests seed open requests at other numbers, and the
        // edit duplicate-guard hard-fails a collision with any other open request. Dots are stripped on mint.
        var body = new HashMap<String, Object>();
        body.put("legalName", "Vlaanderen Logistiek BV");
        body.put("applicantName", "Bram Gecorrigeerd");
        body.put("enterpriseNumber", "0728.456.736");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(204);

        var stored = reload(requestId);
        assertThat(stored.legalName).isEqualTo("Vlaanderen Logistiek BV");
        assertThat(stored.legalEntityIdentifiersViaJoin().iterator().next().identifierUri)
                .isEqualTo(new IdentifierUri(SCHEME_0208, "0728456736"));
    }

    /// An edit PUT round-trips the representative's role and phone: persisted, and readable back unchanged.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-be3", roles = Roles.REQUESTOR)
    void edit_withRepresentativeRoleAndPhone_persistsBoth() {
        var requestId = seed("0726456754", syntheticSub("owner-be3"));

        var body = new HashMap<String, Object>();
        body.put("legalName", "Vlaanderen Logistiek BV");
        body.put("applicantName", "Bram Gecorrigeerd");
        body.put("enterpriseNumber", "0726456754");
        body.put("representativeRole", "Zaakvoerder");
        body.put("representativePhone", "+32 2 123 4567");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(204);

        var stored = reload(requestId);
        assertThat(stored.representativeRole).isEqualTo("Zaakvoerder");
        assertThat(stored.representativePhone).isEqualTo("+32 2 123 4567");
    }

    /// The register identifier is mandatory: an edit can change the enterprise number but never empty it. A blank one
    /// is refused (400) and the stored identifier stays.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-be2", roles = Roles.REQUESTOR)
    void edit_blankEnterpriseNumber_returns400_andKeepsTheStoredIdentifier() {
        var requestId = seed("0730456740", syntheticSub("owner-be2"));

        var body = new HashMap<String, Object>();
        body.put("legalName", "Vlaanderen Logistiek BV");
        body.put("applicantName", "Bram Gecorrigeerd");
        body.put("enterpriseNumber", "");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(400)
                .body("errors.field", hasItem("enterpriseNumber"));

        assertThat(reload(requestId).legalEntityIdentifiersViaJoin().iterator().next().identifierUri)
                .isEqualTo(new IdentifierUri(SCHEME_0208, "0730456740"));
    }

    /// The intake permit block is POST-only, so the edit PUT is NOT anonymous: without a token it is a 401.
    @Test
    void edit_withoutToken_returns401_unauthorized() {
        var body = new HashMap<String, Object>();
        body.put("legalName", "Vlaanderen Logistiek BV");
        body.put("applicantName", "Bram Gecorrigeerd");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + UUID.randomUUID()).then()
                .statusCode(401);
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    void edit_asStranger_returns403_forbidden() {
        given().contentType(ContentType.JSON).body("{}").when().put(PATH + "/" + UUID.randomUUID()).then()
                .statusCode(403);
    }

    private static UUID syntheticSub(String principalName) {
        return UUID.nameUUIDFromBytes(principalName.getBytes(StandardCharsets.UTF_8));
    }

    private OnboardingRequest reload(UUID requestId) {
        return QuarkusTransaction.requiringNew().call(() -> {
            var request = requestRepository.findById(requestId);
            if (request != null) {
                request.legalEntityIdentifiersViaJoin().size();
            }
            return request;
        });
    }

    private UUID seed(String enterpriseDigits, UUID applicantUserId) {
        var request = new OnboardingRequest();
        request.legalName = "Probe BV";
        request.applicantName = "Owen Owner";
        request.applicantEmail = "owen@probe.example";
        request.applicantUserId = applicantUserId;
        request.intakeCountry = "BE";

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(SCHEME_0208, enterpriseDigits);
        request.addIdentifier(identifier);

        request.markCreated();
        QuarkusTransaction.requiringNew().run(() -> {
            identifierRepository.persist(identifier);
            requestRepository.persist(request);
        });
        return request.id;
    }

    /// A website typed without a scheme is completed with `https://` on edit: stored that way, and read back that way.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-be-website2", roles = Roles.REQUESTOR)
    void edit_websiteWithoutScheme_storesItCompletedWithHttps() {
        var requestId = seed("0721458201", syntheticSub("owner-be-website2"));

        var body = new HashMap<String, Object>();
        body.put("legalName", "Vlaanderen Logistiek BV");
        body.put("applicantName", "Bram Gecorrigeerd");
        body.put("website", "www.example.nl");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(204);

        assertThat(reload(requestId).website).isEqualTo("https://www.example.nl");
        given().when().get("/v1/onboarding-requests/" + requestId).then().statusCode(200)
                .body("website", is("https://www.example.nl"));
    }

    /// A website typed as a host and port without a scheme is completed with `https://` on edit: stored that way, and
    /// read back that way.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-be-website6", roles = Roles.REQUESTOR)
    void edit_hostAndPortWithoutScheme_storesItCompletedWithHttps() {
        var requestId = seed("0721458203", syntheticSub("owner-be-website6"));

        var body = new HashMap<String, Object>();
        body.put("legalName", "Vlaanderen Logistiek BV");
        body.put("applicantName", "Bram Gecorrigeerd");
        body.put("website", "www.example.nl:8080");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(204);

        assertThat(reload(requestId).website).isEqualTo("https://www.example.nl:8080");
        given().when().get("/v1/onboarding-requests/" + requestId).then().statusCode(200)
                .body("website", is("https://www.example.nl:8080"));
    }

    /// A request already holding a scheme-less website stays editable: sending that website back unchanged alongside
    /// another edit is accepted, and the save stores it completed with `https://`.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-be-website3", roles = Roles.REQUESTOR)
    void edit_storedWebsiteWithoutScheme_sentBackUnchanged_returns204AndStoresItCompleted() {
        var requestId = seed("0721458202", syntheticSub("owner-be-website3"));
        storeWebsite(requestId, "www.example.nl");

        var body = new HashMap<String, Object>();
        body.put("legalName", "Vlaanderen Logistiek BV");
        body.put("applicantName", "Bram Gecorrigeerd");
        body.put("website", "www.example.nl");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(204);

        var stored = reload(requestId);
        assertThat(stored.legalName).isEqualTo("Vlaanderen Logistiek BV");
        assertThat(stored.applicantName).isEqualTo("Bram Gecorrigeerd");
        assertThat(stored.website).isEqualTo("https://www.example.nl");
    }

    /// Writes `website` straight onto the stored request, past the validation an HTTP write runs.
    private void storeWebsite(UUID requestId, String website) {
        QuarkusTransaction.requiringNew().run(() -> requestRepository.findById(requestId).website = website);
    }

    /// A website with a scheme other than http or https is refused on edit (400) with the translated website key,
    /// before the request is even looked up.
    @ParameterizedTest
    @ValueSource(strings = { "javascript:alert(1)", "data:text/html,x", "vbscript:msgbox(1)", "ftp://example.com" })
    @TestSecurity(user = "owner-be-website", roles = Roles.REQUESTOR)
    void edit_websiteNotAnAbsoluteHttpUrl_returns400WithTheWebsiteUrlKey(String website) {
        var body = new HashMap<String, Object>();
        body.put("legalName", "Vlaanderen Logistiek BV");
        body.put("applicantName", "Bram Gecorrigeerd");
        body.put("website", website);
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + UUID.randomUUID()).then()
                .statusCode(400).body("errors.key", hasItem("onboarding.validation.website.url"));
    }

    /// A locale the portals do not offer is refused (400) at the anonymous intake, before anything is stored or sent
    /// to Keycloak.
    @ParameterizedTest
    @ValueSource(strings = { "fr", "en-US", "<script>", "" })
    void create_unsupportedLocale_returns400WithTheLocaleKey(String locale) {
        var body = new HashMap<String, Object>(validPayload("0794656001"));
        body.put("locale", locale);
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(400)
                .body("errors.key", hasItem("common.validation.locale.supported"));
    }

    /// On edit, a scheme-less website whose completed form is longer than 255 characters is refused (400) with the
    /// website size key, and the stored website is left as it was.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-be-website4", roles = Roles.REQUESTOR)
    void edit_schemeLessWebsiteCompletedPastTheCap_returns400AndLeavesTheStoredWebsite() {
        var requestId = seed("0721458581", syntheticSub("owner-be-website4"));
        storeWebsite(requestId, "https://www.example.nl");

        var body = new HashMap<String, Object>();
        body.put("legalName", "Vlaanderen Logistiek BV");
        body.put("applicantName", "Bram Gecorrigeerd");
        body.put("website", schemeLessWebsite(250));
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(400)
                .body("errors.key", hasItem("onboarding.validation.website.size"))
                .body("errors.field", hasItem("website"));

        assertThat(reload(requestId).website).isEqualTo("https://www.example.nl");
    }

    /// On edit, a scheme-less website whose completed form is exactly 255 characters is stored completed.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-be-website5", roles = Roles.REQUESTOR)
    void edit_schemeLessWebsiteCompletedToExactlyTheCap_returns204AndStoresItCompleted() {
        var requestId = seed("0721458680", syntheticSub("owner-be-website5"));

        var body = new HashMap<String, Object>();
        body.put("legalName", "Vlaanderen Logistiek BV");
        body.put("applicantName", "Bram Gecorrigeerd");
        body.put("website", schemeLessWebsite(247));
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(204);

        assertThat(reload(requestId).website).isEqualTo("https://" + schemeLessWebsite(247));
    }
}
