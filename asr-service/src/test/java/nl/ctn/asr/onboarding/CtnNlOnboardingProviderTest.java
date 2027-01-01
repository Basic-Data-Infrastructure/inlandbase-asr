package nl.ctn.asr.onboarding;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.FakeApplicantAccountProvisioner;
import org.bdinetwork.asr.onboarding.FakeEmailProvider;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.OnboardingReads;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.asr.participant.entity.Participant;
import org.bdinetwork.asr.participant.internal.persistence.ParticipantRepository;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.asr.onboarding.OnboardingFixtures.httpsWebsite;
import static org.bdinetwork.asr.onboarding.OnboardingFixtures.schemeLessWebsite;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.endsWith;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.matchesPattern;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// Tests the CTN NL intake endpoint owned by [CtnNlOnboardingProvider]: status codes, `Location` header, Bean
/// Validation, RFC 9457 problem shapes, and the `{request, continueUrl}` confirmation wrapper. Intake rules themselves
/// are tested at the service interface in [org.bdinetwork.asr.onboarding.OnboardingRequestServiceTest].
@QuarkusTest
class CtnNlOnboardingProviderTest {

    private static final String PATH = "/v1/onboarding/ctn-nl";

    private static Map<String, Object> validPayload(String kvkNumber) {
        var body = new HashMap<String, Object>();
        body.put("legalName", "Acme Logistics B.V.");
        body.put("kvkNumber", kvkNumber);
        body.put("applicantEmail", "alice@acme.example");
        return body;
    }

    @Test
    @Tag("requires-database")
    void create_validMinimalPayload_returns201_ok() {
        given().contentType(ContentType.JSON).body(validPayload("70145679")).when().post(PATH).then().statusCode(201)
                .header("Location", matchesPattern(".*/v1/onboarding-requests/[0-9a-fA-F-]{36}$"))
                .body("request.id", notNullValue()).body("request.status", is("Created"))
                .body("request.submittedAt", nullValue()).body("request.legalName", is("Acme Logistics B.V."))
                .body("request.identifiers.identifierUri.scheme.value.flatten()", hasItem("urn:iso6523:0106"))
                .body("request.identifiers.identifierUri.value.flatten()", hasItem("70145679"))
                .body("request.identifiers.label.flatten()", hasItem("KvK 70145679"))
                // stamped server-side by the NL provider; never client-supplied
                .body("request.intakeCountry", is("NL"))
                // edit-page route carrying this request's id (TDR-CORE-0110)
                .body("continueUrl", matchesPattern("/my-requests/apply\\?requestId=[0-9a-fA-F-]{36}"));
    }

    /// The anonymous caller learns nothing from a claimed account: the confirmation body filed against a claimed email
    /// has no `awaitingHolderConfirmation` property, no `applicantUserId` value, and exactly the key set of the
    /// confirmation for an unclaimed email.
    @Test
    @Tag("requires-database")
    void create_claimedApplicantEmail_responseLeaksNeitherMarkerNorSubAndKeepsKeySet() {
        var claimedEmail = "claimed-" + UUID.randomUUID() + "@acme.example";
        provisioner.seedExistingAccount(claimedEmail);
        var claimed = validPayload(OnboardingFixtures.uniqueKvkNumber());
        claimed.put("applicantEmail", claimedEmail);
        var unclaimed = validPayload(OnboardingFixtures.uniqueKvkNumber());
        unclaimed.put("applicantEmail", "unclaimed-" + UUID.randomUUID() + "@acme.example");

        Map<String, Object> claimedRequest = given().contentType(ContentType.JSON).body(claimed).when().post(PATH)
                .then().statusCode(201).extract().jsonPath().getMap("request");
        Map<String, Object> unclaimedRequest = given().contentType(ContentType.JSON).body(unclaimed).when()
                .post(PATH).then().statusCode(201).extract().jsonPath().getMap("request");

        assertThat(claimedRequest).doesNotContainKey("awaitingHolderConfirmation");
        assertThat(claimedRequest.get("applicantUserId")).isNull();
        assertThat(unclaimedRequest.get("applicantUserId")).isNotNull();
        assertThat(claimedRequest.keySet()).isEqualTo(unclaimedRequest.keySet());
    }

    /// Anonymous intake: the permit block in application.properties must cover the provider's path, or the
    /// authenticated-by-default policy blocks it.
    @Test
    @Tag("requires-database")
    void create_withoutAuthToken_returns201_success() {
        given().contentType(ContentType.JSON).body(validPayload("70245673")).when().post(PATH).then().statusCode(201);
    }

    @Inject
    FakeApplicantAccountProvisioner provisioner;

    @Inject
    FakeEmailProvider emailProvider;

    @Inject
    OnboardingReads reads;

    /// The anonymous intake is the self-service origin: no invitation is mailed (the applicant claims the account with
    /// the access code, straight after submitting). The admin create path mails exactly one invitation, so routing this
    /// endpoint there turns this red.
    @Test
    @Tag("requires-database")
    void create_anonymous_provisionsAccountWithoutInvitation() {
        var email = "self-service-intake@acme.example";
        var body = validPayload("79145600");
        body.put("applicantEmail", email);

        var id = given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(201)
                .extract().path("request.id").toString();

        var sub = reads.findById(UUID.fromString(id)).applicantUserId;
        assertThat(sub).isNotNull();
        assertThat(emailProvider.sentTo(email))
                .noneMatch(request -> request.templateId().equals("applicant-invitation.html"));
    }

    /// Omitting the representative's role and phone stays legal — no validation gate on either (COMP-525).
    @Test
    @Tag("requires-database")
    void create_withoutRepresentativeRoleAndPhone_returns201_ok() {
        given().contentType(ContentType.JSON).body(validPayload("73245674")).when().post(PATH).then().statusCode(201)
                .body("request.representativeRole", nullValue())
                .body("request.representativePhone", nullValue());
    }

    /// A direct POST with no prior `GET /v1/onboarding/intake` lookup must work: the provider's callback is
    /// constructor-injected, never handed over at lookup time (direct posts, restarts mid-form, multi-replica).
    @Test
    @Tag("requires-database")
    void create_withoutPriorStartCall_returns201_ok() {
        given().contentType(ContentType.JSON).body(validPayload("70345678")).when().post(PATH).then().statusCode(201)
                .body("request.status", is("Created"));
    }

    /// Regression: the pre-rename path lost its permit block, so the authenticated-by-default policy rejects it before
    /// routing — intake lives at /v1/onboarding/ctn-nl now.
    @Test
    void create_oldCtnPath_noLongerServed_returns401_unauthorized() {
        given().contentType(ContentType.JSON).body(validPayload("70945675")).when().post("/v1/onboarding/ctn").then()
                .statusCode(401);
    }

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Inject
    ParticipantRepository participantRepository;

    @Test
    @Tag("requires-database")
    void create_duplicateOpenRequest_returns201_success() {
        given().contentType(ContentType.JSON).body(validPayload("70445672")).when().post(PATH).then().statusCode(201);

        given().contentType(ContentType.JSON).body(validPayload("70445672")).when().post(PATH).then().statusCode(201)
                .body("request.warning", matchesPattern(".*already in progress.*"));
    }

    @Test
    @Tag("requires-database")
    void create_activeParticipantExists_returns409_fail() {
        var kvkNumber = "71045678";
        var identifierUri = new IdentifierUri(new SchemeUri("urn:iso6523:0106"), kvkNumber);

        QuarkusTransaction.requiringNew().run(() -> {
            var participant = new Participant();
            participant.status = Participant.Status.Active;
            participantRepository.persist(participant);

            var identifier = new LegalEntityIdentifier();
            participant.addIdentifier(identifier);
            identifier.identifierUri = identifierUri;
            identifierRepository.persist(identifier);
        });

        given().contentType(ContentType.JSON).body(validPayload(kvkNumber)).when().post(PATH).then().statusCode(409)
                .body("status", is(409))
                .body("detail", matchesPattern(".*A participant with KvK " + kvkNumber + " already exists.*"));
    }

    @Test
    void create_kvkNotEightDigits_returns400_fail() {
        given().contentType(ContentType.JSON).body(validPayload("123")).when().post(PATH).then().statusCode(400)
                .body("status", is(400)).body("errors.field", hasItem("kvkNumber"));
    }

    @Test
    void create_missingRequiredField_returns400_fail() {
        var body = validPayload("70545677");
        body.remove("legalName");
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(400).body("errors.field",
                hasItem("legalName"));
    }

    @Test
    void create_malformedEmail_returns400_fail() {
        var body = validPayload("70645671");
        body.put("applicantEmail", "not-an-email");
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(400).body("errors.field",
                hasItem("applicantEmail"));
    }

    /// COMP-560: an address with no top-level domain (`name@organisation`) is rejected — `@Email` alone would accept
    /// it, since RFC 5322 does not require a dot in the domain part.
    @Test
    void create_emailWithoutDomain_returns400_fail() {
        var body = validPayload("70745676");
        body.put("applicantEmail", "alice@acme");
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(400).body("errors.field",
                hasItem("applicantEmail"));
    }

    /// One malformed address yields exactly one violation for the field, not an email and a domain pair.
    @Test
    void create_emailWithoutDomainPart_returns400_oneApplicantEmailViolation() {
        var body = validPayload("70745692");
        body.put("applicantEmail", "name@");
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(400)
                .body("errors.field.findAll { it == 'applicantEmail' }.size()", is(1));
    }

    /// COMP-560: the accepting counterpart of [#create_emailWithoutDomain_returns400_fail] — a dotted top-level domain
    /// is admitted.
    @Test
    @Tag("requires-database")
    void create_emailWithDomain_returns201_ok() {
        var body = validPayload("70745684");
        body.put("applicantEmail", "alice@acme.example.com");
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(201);
    }

    /// Boundary: 127 characters is the cap and is accepted.
    @Test
    @Tag("requires-database")
    void create_legalName127Chars_returns201_ok() {
        var body = validPayload("71145672");
        body.put("legalName", "A".repeat(127));
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(201);
    }

    /// Boundary: 128 characters exceeds the cap and is rejected.
    @Test
    void create_legalName128Chars_returns400_fail() {
        var body = validPayload("71245677");
        body.put("legalName", "A".repeat(128));
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(400).body("errors.field",
                hasItem("legalName"));
    }

    // --- Requestor edit PUT (D3/COMP-287) ---

    @Inject
    OnboardingRequestRepository requestRepository;

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    private static Map<String, Object> editPayload() {
        var body = new HashMap<String, Object>();
        body.put("legalName", "Acme Logistics International B.V.");
        body.put("applicantName", "Alice Corrected");
        return body;
    }

    /// Owner edits a Draft request and re-mints the KvK number: 204, the scalar field updated and the identifier
    /// re-minted to the canonical 0106 Identifier URI.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-nl", roles = Roles.REQUESTOR)
    void edit_asRequestorOwner_returns204_ok() {
        var requestId = seed("72145676", Status.Created, syntheticSub("owner-nl"));

        var body = editPayload();
        body.put("kvkNumber", "72245670");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(204);

        var stored = reload(requestId);
        assertThat(stored.legalName).isEqualTo("Acme Logistics International B.V.");
        assertThat(stored.legalEntityIdentifiersViaJoin().iterator().next().identifierUri)
                .isEqualTo(new IdentifierUri(SCHEME_0106, "72245670"));
    }

    /// Non-identifier fields stay editable while Submitted; omitting the KvK number leaves the (frozen)
    /// identifier untouched.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-nl2", roles = Roles.REQUESTOR)
    void edit_ownerEditsInProgressNonIdentifierFields_returns204() {
        var requestId = seed("72345675", Status.InProgress, syntheticSub("owner-nl2"));

        given().contentType(ContentType.JSON).body(editPayload()).when().put(PATH + "/" + requestId).then()
                .statusCode(204);

        var stored = reload(requestId);
        assertThat(stored.legalName).isEqualTo("Acme Logistics International B.V.");
        assertThat(stored.legalEntityIdentifiersViaJoin().iterator().next().identifierUri)
                .isEqualTo(new IdentifierUri(SCHEME_0106, "72345675"));
    }

    /// COMP-525: an edit PUT round-trips the representative's role and phone the same way it round-trips the other
    /// optional scalars — persisted, and readable back unchanged.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-nl5", roles = Roles.REQUESTOR)
    void edit_withRepresentativeRoleAndPhone_persistsBoth() {
        var requestId = seed("72945672", Status.InProgress, syntheticSub("owner-nl5"));

        var body = editPayload();
        body.put("representativeRole", "Operations Manager");
        body.put("representativePhone", "+31 20 555 1234");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(204);

        var stored = reload(requestId);
        assertThat(stored.representativeRole).isEqualTo("Operations Manager");
        assertThat(stored.representativePhone).isEqualTo("+31 20 555 1234");
    }

    /// The identifier is frozen once Submitted: changing the KvK number on a Submitted request is refused (409).
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-nl3", roles = Roles.REQUESTOR)
    void edit_identifierChangeOnSubmitted_returns409() {
        var requestId = seed("72445688", Status.NeedsReview, syntheticSub("owner-nl3"));

        var body = editPayload();
        body.put("kvkNumber", "72544678");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(409);
    }

    /// A Created request waiting for the account holder is not editable, and the 409 names that wait instead of listing
    /// Created among the states that forbid the edit.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-nl-holder", roles = Roles.REQUESTOR)
    void edit_requestAwaitingHolderConfirmation_returns409NamingTheHolderWait() {
        var requestId = seedAwaitingHolder("73145670", syntheticSub("owner-nl-holder"));

        given().contentType(ContentType.JSON).body(editPayload()).when().put(PATH + "/" + requestId).then()
                .statusCode(409).body("type", endsWith("not-editable"))
                .body("detail", containsString("account holder"))
                .body("detail", not(containsString("not while Created")));
    }

    /// An identifier change on a SentBack request is refused, and the 409 names identifiers as editable only while
    /// Created or InProgress instead of listing SentBack among the allowed states.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-nl-sentback", roles = Roles.REQUESTOR)
    void edit_identifierChangeOnSentBack_returns409NamingIdentifiers() {
        var requestId = seed("73445671", Status.SentBack, syntheticSub("owner-nl-sentback"));

        var body = editPayload();
        body.put("kvkNumber", "73445672");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(409)
                .body("type", endsWith("not-editable")).body("detail", containsString("Identifiers may only be edited"))
                .body("detail", containsString("Created")).body("detail", containsString("InProgress"))
                .body("detail", containsString("SentBack"))
                .body("detail", not(containsString("or SentBack, not while SentBack")));
    }

    /// A SentBack request stays editable for every field except the identifier.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-nl-sentback2", roles = Roles.REQUESTOR)
    void edit_ownerEditsSentBackNonIdentifierFields_returns204() {
        var requestId = seed("73545675", Status.SentBack, syntheticSub("owner-nl-sentback2"));

        given().contentType(ContentType.JSON).body(editPayload()).when().put(PATH + "/" + requestId).then()
                .statusCode(204);

        var stored = reload(requestId);
        assertThat(stored.legalName).isEqualTo("Acme Logistics International B.V.");
        assertThat(stored.legalEntityIdentifiersViaJoin().iterator().next().identifierUri)
                .isEqualTo(new IdentifierUri(SCHEME_0106, "73545675"));
    }

    /// A request in a non-editable status keeps the status-based message, verbatim.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-nl-review", roles = Roles.REQUESTOR)
    void edit_requestInNeedsReview_returns409WithTheStatusMessage() {
        var requestId = seed("73245679", Status.NeedsReview, syntheticSub("owner-nl-review"));

        given().contentType(ContentType.JSON).body(editPayload()).when().put(PATH + "/" + requestId).then()
                .statusCode(409).body("type", endsWith("not-editable")).body("detail", is(
                        "An onboarding request may only be edited while Created, InProgress or SentBack, not while NeedsReview"));
    }

    /// The register identifier is mandatory: an edit can change the KvK number but never empty it. A blank one is
    /// refused (400) and the stored identifier stays.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-nl6", roles = Roles.REQUESTOR)
    void edit_blankKvkNumber_returns400_andKeepsTheStoredIdentifier() {
        var requestId = seed("73045678", Status.Created, syntheticSub("owner-nl6"));

        var body = editPayload();
        body.put("kvkNumber", "");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(400)
                .body("errors.field", hasItem("kvkNumber"));

        assertThat(reload(requestId).legalEntityIdentifiersViaJoin().iterator().next().identifierUri)
                .isEqualTo(new IdentifierUri(SCHEME_0106, "73045678"));
    }

    /// A requestor who does not own the request is refused (403), before any state check.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "stranger-nl", roles = Roles.REQUESTOR)
    void edit_asStranger_returns403_forbidden() {
        var requestId = seed("72645679", Status.Created, UUID.randomUUID());

        given().contentType(ContentType.JSON).body(editPayload()).when().put(PATH + "/" + requestId).then()
                .statusCode(403);
    }

    /// The intake permit block is POST-only, so the edit PUT is NOT anonymous: without a token it is a 401.
    @Test
    void edit_withoutToken_returns401_unauthorized() {
        given().contentType(ContentType.JSON).body(editPayload()).when().put(PATH + "/" + UUID.randomUUID()).then()
                .statusCode(401);
    }

    /// Duplicate open requests are allowed on edit as at intake: re-minting a Created request's identifier to one
    /// another open request holds answers 204 and stores the new identifier.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-nl4", roles = Roles.REQUESTOR)
    void edit_identifierHeldByOtherOpenRequest_returns204() {
        seed("72745673", Status.NeedsReview, UUID.randomUUID());
        var requestId = seed("72845678", Status.Created, syntheticSub("owner-nl4"));

        var body = editPayload();
        body.put("kvkNumber", "72745673");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(204);

        assertThat(reload(requestId).legalEntityIdentifiersViaJoin()).singleElement()
                .extracting(identifier -> identifier.identifierUri.value()).isEqualTo("72745673");
    }

    /// The edit DTO carries the same cap: a legalName over 127 characters is rejected on PUT too.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-nl5", roles = Roles.REQUESTOR)
    void edit_legalName128Chars_returns400_fail() {
        var requestId = seed("72945672", Status.Created, syntheticSub("owner-nl5"));

        var body = editPayload();
        body.put("legalName", "A".repeat(128));
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(400)
                .body("errors.field", hasItem("legalName"));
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

    private UUID seed(String kvkNumber, Status target, UUID applicantUserId) {
        return seed(kvkNumber, target, applicantUserId, request -> {
        });
    }

    /// A Created request whose intake reused an existing account's email, so it waits for that holder's confirmation.
    private UUID seedAwaitingHolder(String kvkNumber, UUID applicantUserId) {
        return seed(kvkNumber, Status.Created, applicantUserId, request -> request.awaitingHolderConfirmation = true);
    }

    private UUID seed(String kvkNumber, Status target, UUID applicantUserId, Consumer<OnboardingRequest> adjust) {
        var request = new OnboardingRequest();
        request.legalName = "Probe Co B.V.";
        request.applicantName = "Owen Owner";
        request.applicantEmail = "owen@probe.example";
        request.applicantUserId = applicantUserId;
        request.intakeCountry = "NL";
        request.submittedAt = Instant.now();

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(SCHEME_0106, kvkNumber);
        request.addIdentifier(identifier);

        request.markCreated();
        adjust.accept(request);
        if (target == Status.NeedsReview || target == Status.SentBack) {
            request.transitionTo(Status.NeedsReview);
        }
        if (target == Status.SentBack) {
            request.transitionTo(Status.SentBack);
        }
        QuarkusTransaction.requiringNew().run(() -> {
            identifierRepository.persist(identifier);
            requestRepository.persist(request);
        });
        return request.id;
    }

    /// A website typed without a scheme is completed with `https://` on edit: stored that way, and read back that way.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-nl-website2", roles = Roles.REQUESTOR)
    void edit_websiteWithoutScheme_storesItCompletedWithHttps() {
        var requestId = seed("72145822", Status.InProgress, syntheticSub("owner-nl-website2"));

        var body = editPayload();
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
    @TestSecurity(user = "owner-nl-website7", roles = Roles.REQUESTOR)
    void edit_hostAndPortWithoutScheme_storesItCompletedWithHttps() {
        var requestId = seed("72145827", Status.InProgress, syntheticSub("owner-nl-website7"));

        var body = editPayload();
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
    @TestSecurity(user = "owner-nl-website3", roles = Roles.REQUESTOR)
    void edit_storedWebsiteWithoutScheme_sentBackUnchanged_returns204AndStoresItCompleted() {
        var requestId = seed("72145823", Status.InProgress, syntheticSub("owner-nl-website3"),
                request -> request.website = "www.example.nl");

        var body = editPayload();
        body.put("website", "www.example.nl");
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(204);

        var stored = reload(requestId);
        assertThat(stored.legalName).isEqualTo("Acme Logistics International B.V.");
        assertThat(stored.website).isEqualTo("https://www.example.nl");
    }

    /// A website with a scheme other than http or https is refused on edit (400) with the translated website key,
    /// before the request is even looked up.
    @ParameterizedTest
    @ValueSource(strings = { "javascript:alert(1)", "data:text/html,x", "vbscript:msgbox(1)", "ftp://example.com" })
    @TestSecurity(user = "owner-nl-website", roles = Roles.REQUESTOR)
    void edit_websiteNotAnAbsoluteHttpUrl_returns400WithTheWebsiteUrlKey(String website) {
        var body = editPayload();
        body.put("website", website);
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + UUID.randomUUID()).then()
                .statusCode(400).body("errors.key", hasItem("onboarding.validation.website.url"));
    }

    /// A locale the portals do not offer is refused (400) at the anonymous intake, before anything is stored or sent
    /// to Keycloak.
    @ParameterizedTest
    @ValueSource(strings = { "fr", "en-US", "<script>", "" })
    void create_unsupportedLocale_returns400WithTheLocaleKey(String locale) {
        var body = new HashMap<String, Object>(validPayload("79465600"));
        body.put("locale", locale);
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(400)
                .body("errors.key", hasItem("common.validation.locale.supported"));
    }

    /// Every tag the portals send at intake — the full ones and the bare languages — is accepted, and so is none.
    @ParameterizedTest
    @CsvSource(nullValues = "null", value = { "en-GB, 79465601", "nl-NL, 79465602", "de-DE, 79465603", "en, 79465604",
            "nl, 79465605", "de, 79465606", "null, 79465607" })
    @Tag("requires-database")
    void create_supportedOrAbsentLocale_returns201(@Nullable String locale, String kvkNumber) {
        var body = validPayload(kvkNumber);
        body.put("locale", locale);
        given().contentType(ContentType.JSON).body(body).when().post(PATH).then().statusCode(201);
    }

    /// On edit, a scheme-less website whose completed form is longer than 255 characters is refused (400) with the
    /// website size key, and the stored website is left as it was.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-nl-website4", roles = Roles.REQUESTOR)
    void edit_schemeLessWebsiteCompletedPastTheCap_returns400AndLeavesTheStoredWebsite() {
        var requestId = seed("72145824", Status.InProgress, syntheticSub("owner-nl-website4"),
                request -> request.website = "https://www.example.nl");

        var body = editPayload();
        body.put("website", schemeLessWebsite(250));
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(400)
                .body("errors.key", hasItem("onboarding.validation.website.size"))
                .body("errors.field", hasItem("website"));

        assertThat(reload(requestId).website).isEqualTo("https://www.example.nl");
    }

    /// On edit, a scheme-less website whose completed form is exactly 255 characters is stored completed.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-nl-website5", roles = Roles.REQUESTOR)
    void edit_schemeLessWebsiteCompletedToExactlyTheCap_returns204AndStoresItCompleted() {
        var requestId = seed("72145825", Status.InProgress, syntheticSub("owner-nl-website5"));

        var body = editPayload();
        body.put("website", schemeLessWebsite(247));
        given().contentType(ContentType.JSON).body(body).when().put(PATH + "/" + requestId).then().statusCode(204);

        assertThat(reload(requestId).website).isEqualTo("https://" + schemeLessWebsite(247));
    }

    /// An `https://` website is judged as typed: exactly 255 characters is accepted on edit, 256 is refused for
    /// its length.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-nl-website6", roles = Roles.REQUESTOR)
    void edit_httpsWebsiteAtAndPastTheCap_acceptsExactlyTheCapAndRefusesOneMore() {
        var requestId = seed("72145826", Status.InProgress, syntheticSub("owner-nl-website6"));

        var atTheCap = editPayload();
        atTheCap.put("website", httpsWebsite(255));
        given().contentType(ContentType.JSON).body(atTheCap).when().put(PATH + "/" + requestId).then()
                .statusCode(204);
        assertThat(reload(requestId).website).isEqualTo(httpsWebsite(255));

        var pastTheCap = editPayload();
        pastTheCap.put("website", httpsWebsite(256));
        given().contentType(ContentType.JSON).body(pastTheCap).when().put(PATH + "/" + requestId).then()
                .statusCode(400).body("errors.key", hasItem("onboarding.validation.website.size"))
                .body("errors.field", hasItem("website"));
        assertThat(reload(requestId).website).isEqualTo(httpsWebsite(255));
    }
}
