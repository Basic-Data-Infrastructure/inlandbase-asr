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
import org.bdinetwork.asr.participant.internal.persistence.LegalEntityRepository;
import org.bdinetwork.asr.participant.internal.persistence.ParticipantRepository;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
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

/// Tests the CTN DE intake endpoint owned by [CtnDeOnboardingProvider]: anonymous POST, 201 + `Location` + `{request,
/// continueUrl}` wrapper, that the German register court/type/number are minted into an EUID Identifier URI
/// (`urn:bdi:legal-id:euid:DE<courtCode>.<type><number>` — never an ISO 6523 0106 URI), and that validation/duplicate
/// rules hold. Exhaustive validation shapes are covered once in [CtnNlOnboardingProviderTest]; intake rules at the
/// service interface in [org.bdinetwork.asr.onboarding.OnboardingRequestServiceTest].
@QuarkusTest
class CtnDeOnboardingProviderTest {

    private static final String PATH = "/v1/onboarding/ctn-de";

    private static Map<String, Object> validPayload(String registerType, String registerNumber) {
        var body = new HashMap<String, Object>();
        body.put("legalName", "Rheinland Spedition GmbH");
        body.put("registerCourt", "München");
        body.put("registerType", registerType);
        body.put("registerNumber", registerNumber);
        body.put("applicantEmail", "dieter@rheinland.example");
        return body;
    }

    /// Anonymous intake: the DE path needs its OWN permit block — Quarkus most-specific-path matching means the ctn-nl
    /// permit never covers it.
    @Test
    @Tag("requires-database")
    void create_validMinimalPayloadWithoutAuthToken_returns201_ok() {
        given().contentType(ContentType.JSON).body(validPayload("HRB", "71145")).when().post(PATH).then()
                .statusCode(201).header("Location", matchesPattern(".*/v1/onboarding-requests/[0-9a-fA-F-]{36}$"))
                .body("request.id", notNullValue()).body("request.status", is("Created"))
                .body("request.submittedAt", nullValue()).body("request.legalName", is("Rheinland Spedition GmbH"))
                // stamped server-side by the DE provider; never client-supplied
                .body("request.intakeCountry", is("DE"))
                // edit-page route carrying this request's id (TDR-CORE-0110)
                .body("continueUrl", matchesPattern("/my-requests/apply\\?requestId=[0-9a-fA-F-]{36}"));
    }

    /// The German register entry is minted into an EUID Identifier URI, never an ISO 6523 0106 URI. The court code is
    /// resolved from the entered register court via [BrisCourtCodes]: "München" resolves to its own verified BRIS code
    /// `D2601V` (no longer the Hamburg fallback). The value combines court code, register type and number.
    @Test
    @Tag("requires-database")
    void create_validRegisterEntry_mintsEuidUri_success() {
        given().contentType(ContentType.JSON).body(validPayload("HRB", "12345")).when().post(PATH).then()
                .statusCode(201)
                .body("request.identifiers.identifierUri.scheme.value.flatten()", hasItem("urn:bdi:legal-id:euid"))
                .body("request.identifiers.identifierUri.value.flatten()", hasItem("DED2601V.HRB12345"));
    }

    /// COMP-1157: the primary identifier reads as a prefixed EUID label, not the raw URN — German entries have no
    /// scheme of their own by design (ADR-00011), so this is the only label a DE request ever shows.
    @Test
    @Tag("requires-database")
    void create_validRegisterEntry_rendersEuidLabel() {
        given().contentType(ContentType.JSON).body(validPayload("HRB", "12345")).when().post(PATH).then()
                .statusCode(201).body("request.identifiers.label.flatten()", hasItem("EUID DED2601V.HRB12345"));
    }

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Inject
    LegalEntityRepository legalEntityRepository;

    @Inject
    ParticipantRepository participantRepository;

    @Test
    @Tag("requires-database")
    void create_duplicateOpenRequest_returns201_success() {
        given().contentType(ContentType.JSON).body(validPayload("HRB", "71245")).when().post(PATH).then()
                .statusCode(201);

        given().contentType(ContentType.JSON).body(validPayload("HRB", "71245")).when().post(PATH).then()
                .statusCode(201).body("request.warning", matchesPattern(".*already in progress.*"));
    }

    @Test
    @Tag("requires-database")
    void create_activeParticipantExists_returns409_fail() {
        var registerNumber = "71345";
        seedParticipantHolding(munichEuid("HRB", registerNumber), Participant.Status.Active);

        given().contentType(ContentType.JSON).body(validPayload("HRB", registerNumber)).when().post(PATH).then()
                .statusCode(409).body("status", is(409))
                .body("detail", matchesPattern(".*A participant with .*" + "DED2601V.HRB" + registerNumber + ".*"));
    }

    /// A Suspended participant still holds its EUID, so a German intake for the same register entry is refused as one
    /// for an Active participant's is.
    @Test
    @Tag("requires-database")
    void create_suspendedParticipantExists_returns409_fail() {
        var registerNumber = "71346";
        seedParticipantHolding(munichEuid("HRB", registerNumber), Participant.Status.Suspended);

        given().contentType(ContentType.JSON).body(validPayload("HRB", registerNumber)).when().post(PATH).then()
                .statusCode(409).body("status", is(409))
                .body("detail", is("A participant with EUID DED2601V.HRB" + registerNumber + " already exists"));
    }

    /// The EUID the München payload mints: [BrisCourtCodes] resolves court "München" to BRIS code `D2601V`. A seed at
    /// any other court code misses the intake's lookup and lets the intake succeed as a 201.
    private static IdentifierUri munichEuid(String registerType, String registerNumber) {
        return new IdentifierUri(new SchemeUri("urn:bdi:legal-id:euid"), "DED2601V." + registerType + registerNumber);
    }

    private void seedParticipantHolding(IdentifierUri identifierUri, Participant.Status status) {
        QuarkusTransaction.requiringNew().run(() -> {
            var participant = new Participant();
            participant.status = status;
            participantRepository.persist(participant);

            var identifier = new LegalEntityIdentifier();
            participant.addIdentifier(identifier);
            identifier.identifierUri = identifierUri;
            identifierRepository.persist(identifier);
        });
    }

    @Test
    void create_unknownRegisterType_returns400_fail() {
        given().contentType(ContentType.JSON).body(validPayload("ZZZ", "12345")).when().post(PATH).then()
                .statusCode(400).body("status", is(400)).body("errors.field", hasItem("registerType"));
    }

    /// A non-blank Registergericht that does not resolve to a BRIS/EUID court code (absent from [BrisCourtCodes]) is
    /// rejected at intake via the central exception mapper, rather than silently minting a malformed EUID with an empty
    /// court segment. Parity with the bulk-import row mapper's unknown-court rejection (#90). Pure validation — rejected
    /// before the resource body runs, so nothing is persisted and no database is touched.
    @Test
    void create_unknownRegisterCourt_returns400_fail() {
        var body = validPayload("HRB", "12345");
        body.put("registerCourt", "Atlantis");

        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(400)
                .body("status", is(400)).body("errors.field", hasItem("registerCourt"));
    }

    @Test
    void create_nonNumericRegisterNumber_returns400_fail() {
        given().contentType(ContentType.JSON).body(validPayload("HRB", "ABC")).when().post(PATH).then().statusCode(400)
                .body("status", is(400)).body("errors.field", hasItem("registerNumber"));
    }

    /// COMP-560: mirrors [CtnNlOnboardingProviderTest#create_emailWithoutDomain_returns400_fail] for this country's
    /// intake DTO — the constraint lives on the shared `applicantEmail` shape all three country DTOs declare.
    @Test
    void create_emailWithoutDomain_returns400_fail() {
        var body = validPayload("HRB", "71545");
        body.put("applicantEmail", "dieter@rheinland");
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(400)
                .body("errors.field", hasItem("applicantEmail"));
    }

    /// COMP-663: the accepting counterpart of [#create_emailWithoutDomain_returns400_fail] — a dotted top-level domain
    /// is admitted.
    @Test
    @Tag("requires-database")
    void create_emailWithDomain_returns201_ok() {
        var body = validPayload("HRB", "71645");
        body.put("applicantEmail", "dieter@rheinland.example.com");
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(201);
    }

    /// Boundary: 128 characters exceeds the shared cap and is rejected. The full boundary pair (127 accepted, 128
    /// rejected) is exercised once against the country-agnostic DTO in CtnNlOnboardingProviderTest.
    @Test
    void create_legalName128Chars_returns400_fail() {
        var body = validPayload("HRB", "71345");
        body.put("legalName", "A".repeat(128));
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(400).body("errors.field",
                hasItem("legalName"));
    }

    // --- Requestor edit PUT (D3/COMP-287) ---

    @Inject
    OnboardingRequestRepository requestRepository;

    private static final SchemeUri SCHEME_EUID = new SchemeUri("urn:bdi:legal-id:euid");

    /// Owner edits a Draft DE request and re-mints the register triple into the EUID (never an ISO 6523 URI): 204, the
    /// scalar field updated and the identifier re-minted.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-de", roles = Roles.REQUESTOR)
    void edit_asRequestorOwner_returns204_ok() {
        var requestId = seed("DED2601V.HRB79945", syntheticSub("owner-de"));

        var body = new HashMap<String, Object>();
        body.put("legalName", "Rheinland Spedition GmbH");
        body.put("applicantName", "Dieter Korrigiert");
        body.put("registerCourt", "München");
        body.put("registerType", "HRB");
        body.put("registerNumber", "88888");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(204);

        var stored = reload(requestId);
        assertThat(stored.legalName).isEqualTo("Rheinland Spedition GmbH");
        assertThat(stored.legalEntityIdentifiersViaJoin().iterator().next().identifierUri)
                .isEqualTo(new IdentifierUri(SCHEME_EUID, "DED2601V.HRB88888"));
    }

    /// An edit PUT round-trips the representative's role and phone: persisted, and readable back unchanged.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-de3", roles = Roles.REQUESTOR)
    void edit_withRepresentativeRoleAndPhone_persistsBoth() {
        var requestId = seed("DED2601V.HRB79947", syntheticSub("owner-de3"));

        var body = new HashMap<String, Object>();
        body.put("legalName", "Rheinland Spedition GmbH");
        body.put("applicantName", "Dieter Korrigiert");
        body.put("registerCourt", "München");
        body.put("registerType", "HRB");
        body.put("registerNumber", "79947");
        body.put("representativeRole", "Geschäftsführer");
        body.put("representativePhone", "+49 30 1234567");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(204);

        var stored = reload(requestId);
        assertThat(stored.representativeRole).isEqualTo("Geschäftsführer");
        assertThat(stored.representativePhone).isEqualTo("+49 30 1234567");
    }

    /// The register identifier is mandatory: an edit can change the court, type and number but never empty any of them.
    /// A blank court (which `@ResolvableRegisterCourt` alone lets through) or a group with a part missing is refused
    /// (400), and the stored identifier stays.
    @ParameterizedTest(name = "court={0}, type={1}, number={2}")
    @CsvSource(nullValues = "null", value = { "'', HRB, 88889", "null, HRB, 88889", "München, null, 88889",
            "München, HRB, null" })
    @Tag("requires-database")
    @TestSecurity(user = "owner-de2", roles = Roles.REQUESTOR)
    void edit_blankOrMissingRegisterPart_returns400_andKeepsTheStoredIdentifier(
            @Nullable String court,
            @Nullable String type,
            @Nullable String number) {
        var requestId = seed("DED2601V.HRB79946", syntheticSub("owner-de2"));

        var body = new HashMap<String, Object>();
        body.put("legalName", "Rheinland Spedition GmbH");
        body.put("applicantName", "Dieter Korrigiert");
        body.put("registerCourt", court);
        body.put("registerType", type);
        body.put("registerNumber", number);
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(400)
                .body("errors.field", hasItem("registerIdentifierComplete"));

        assertThat(reload(requestId).legalEntityIdentifiersViaJoin().iterator().next().identifierUri)
                .isEqualTo(new IdentifierUri(SCHEME_EUID, "DED2601V.HRB79946"));
    }

    /// The intake permit block is POST-only, so the edit PUT is NOT anonymous: without a token it is a 401.
    @Test
    void edit_withoutToken_returns401_unauthorized() {
        var body = new HashMap<String, Object>();
        body.put("legalName", "Rheinland Spedition GmbH");
        body.put("applicantName", "Dieter Korrigiert");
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

    private UUID seed(String euidValue, UUID applicantUserId) {
        var request = new OnboardingRequest();
        request.legalName = "Probe GmbH";
        request.applicantName = "Owen Owner";
        request.applicantEmail = "owen@probe.example";
        request.applicantUserId = applicantUserId;
        request.intakeCountry = "DE";

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(SCHEME_EUID, euidValue);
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
    @TestSecurity(user = "owner-de-website2", roles = Roles.REQUESTOR)
    void edit_websiteWithoutScheme_storesItCompletedWithHttps() {
        var requestId = seed("DED2601V.HRB79948", syntheticSub("owner-de-website2"));

        var body = new HashMap<String, Object>();
        body.put("legalName", "Rheinland Spedition GmbH");
        body.put("applicantName", "Dieter Korrigiert");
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
    @TestSecurity(user = "owner-de-website6", roles = Roles.REQUESTOR)
    void edit_hostAndPortWithoutScheme_storesItCompletedWithHttps() {
        var requestId = seed("DED2601V.HRB79957", syntheticSub("owner-de-website6"));

        var body = new HashMap<String, Object>();
        body.put("legalName", "Rheinland Spedition GmbH");
        body.put("applicantName", "Dieter Korrigiert");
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
    @TestSecurity(user = "owner-de-website3", roles = Roles.REQUESTOR)
    void edit_storedWebsiteWithoutScheme_sentBackUnchanged_returns204AndStoresItCompleted() {
        var requestId = seed("DED2601V.HRB79949", syntheticSub("owner-de-website3"));
        storeWebsite(requestId, "www.example.nl");

        var body = new HashMap<String, Object>();
        body.put("legalName", "Rheinland Spedition GmbH");
        body.put("applicantName", "Dieter Korrigiert");
        body.put("website", "www.example.nl");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(204);

        var stored = reload(requestId);
        assertThat(stored.legalName).isEqualTo("Rheinland Spedition GmbH");
        assertThat(stored.applicantName).isEqualTo("Dieter Korrigiert");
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
    @TestSecurity(user = "owner-de-website", roles = Roles.REQUESTOR)
    void edit_websiteNotAnAbsoluteHttpUrl_returns400WithTheWebsiteUrlKey(String website) {
        var body = new HashMap<String, Object>();
        body.put("legalName", "Rheinland Spedition GmbH");
        body.put("applicantName", "Dieter Korrigiert");
        body.put("website", website);
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + UUID.randomUUID()).then()
                .statusCode(400).body("errors.key", hasItem("onboarding.validation.website.url"));
    }

    /// A locale the portals do not offer is refused (400) at the anonymous intake, before anything is stored or sent
    /// to Keycloak.
    @ParameterizedTest
    @ValueSource(strings = { "fr", "en-US", "<script>", "" })
    void create_unsupportedLocale_returns400WithTheLocaleKey(String locale) {
        var body = new HashMap<String, Object>(validPayload("HRB", "79465"));
        body.put("locale", locale);
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(400)
                .body("errors.key", hasItem("common.validation.locale.supported"));
    }

    /// On edit, a scheme-less website whose completed form is longer than 255 characters is refused (400) with the
    /// website size key, and the stored website is left as it was.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-de-website4", roles = Roles.REQUESTOR)
    void edit_schemeLessWebsiteCompletedPastTheCap_returns400AndLeavesTheStoredWebsite() {
        var requestId = seed("DED2601V.HRB79955", syntheticSub("owner-de-website4"));
        storeWebsite(requestId, "https://www.example.nl");

        var body = new HashMap<String, Object>();
        body.put("legalName", "Rheinland Spedition GmbH");
        body.put("applicantName", "Dieter Korrigiert");
        body.put("website", schemeLessWebsite(250));
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(400)
                .body("errors.key", hasItem("onboarding.validation.website.size"))
                .body("errors.field", hasItem("website"));

        assertThat(reload(requestId).website).isEqualTo("https://www.example.nl");
    }

    /// On edit, a scheme-less website whose completed form is exactly 255 characters is stored completed.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-de-website5", roles = Roles.REQUESTOR)
    void edit_schemeLessWebsiteCompletedToExactlyTheCap_returns204AndStoresItCompleted() {
        var requestId = seed("DED2601V.HRB79956", syntheticSub("owner-de-website5"));

        var body = new HashMap<String, Object>();
        body.put("legalName", "Rheinland Spedition GmbH");
        body.put("applicantName", "Dieter Korrigiert");
        body.put("website", schemeLessWebsite(247));
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(204);

        assertThat(reload(requestId).website).isEqualTo("https://" + schemeLessWebsite(247));
    }
}
