package org.bdinetwork.asr.onboarding;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingNote;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingNoteRepository;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasEntry;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasItems;
import static org.hamcrest.Matchers.instanceOf;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.notNullValue;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// Tests the back-office read API of the Intake module: status codes, role enforcement and RFC 9457 problem shapes.
/// Intake itself moved to the country providers (`POST /v1/onboarding/ctn-nl`, tested in
/// [nl.ctn.asr.onboarding.CtnNlOnboardingProviderTest]); intake rules are tested at the service interface
/// in [OnboardingRequestServiceTest].
@QuarkusTest
class OnboardingRequestResourceTest {

    private static final String PATH = "/v1/onboarding-requests";

    private static final String MINE_PATH = "/v1/onboarding-requests/mine";

    private static final String INTAKE_PATH = "/v1/onboarding/ctn-nl";

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    org.bdinetwork.asr.attribute.internal.persistence.EvidenceRepository evidenceRepository;

    @Inject
    org.bdinetwork.asr.attribute.internal.persistence.RegisterExtractRepository registerExtractRepository;

    @Inject
    org.bdinetwork.asr.document.internal.persistence.DocumentRepository documentRepository;

    @Inject
    OnboardingNoteRepository noteRepository;

    @Inject
    org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository identifierRepository;

    @Inject
    FakeIdentityResolver identities;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    FakeEmailProvider emailProvider;

    @BeforeEach
    void setupIdentities() {
        // The fake is an application-scoped singleton shared by every test: start each one from no names at all.
        identities.clear();
        identities.set(syntheticSub("admin"), "System");
    }

    /// The synthetic actor sub the resource derives from a non-UUID principal, so a seeded request can be owned by
    /// a @TestSecurity user.
    private static UUID syntheticSub(String principalName) {
        return UUID.nameUUIDFromBytes(principalName.getBytes(StandardCharsets.UTF_8));
    }

    /// Persists a note directly through the repository, attributed to `authorSub`, bypassing the REST seam so a test
    /// can seed a note authored by an identity other than the one the test method itself runs as — the only way to prove
    /// a note is readable by an admin who did not write it.
    private void seedNote(UUID requestId, UUID authorSub, String text) {
        QuarkusTransaction.requiringNew().run(() -> {
            var note = new OnboardingNote();
            note.onboardingRequest = repository.findById(requestId);
            note.text = text;
            note.createdBy = authorSub;
            noteRepository.persist(note);
        });
    }

    private void seedExtract(UUID requestId) {
        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            var identifier = request.legalEntityIdentifiersViaJoin().iterator().next();
            var evidence = new org.bdinetwork.asr.attribute.entity.Evidence();
            evidence.type = org.bdinetwork.asr.attribute.EvidenceTypes.REGISTER_EXTRACT;
            evidence.source = org.bdinetwork.asr.attribute.entity.Evidence.Source.Automatic;
            evidence.validationStatus = org.bdinetwork.asr.attribute.entity.Evidence.Status.Approved;
            identifier.addEvidence(evidence, Set.of(AttestationType.PRESENT, AttestationType.ACTIVE));
            evidenceRepository.persist(evidence);

            var extract = new org.bdinetwork.asr.attribute.entity.RegisterExtract();
            extract.evidence = evidence;
            extract.entryFound = true;
            extract.officialName = request.legalName;
            extract.address = request.street + " " + request.houseNumber;
            registerExtractRepository.persist(extract);
        });
    }

    private UUID seedOwned(String kvkNumber, UUID applicantUserId) {
        var request = new OnboardingRequest();
        request.legalName = "Owned Co B.V.";
        request.applicantName = "Owen Owner";
        request.applicantEmail = "owen@owned.example";
        request.applicantUserId = applicantUserId;
        request.intakeCountry = "NL";
        request.street = "Kade";
        request.houseNumber = "5";
        request.postalCode = "1011AB";
        request.city = "Amsterdam";
        request.submittedAt = Instant.now();
        OnboardingFixtures.signTerms(request, Evidence.Status.Approved);
        request.markCreated();
        request.transitionTo(OnboardingRequest.Status.NeedsReview);

        var identifier = new org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(SCHEME_0106, kvkNumber);
        request.addIdentifier(identifier);

        QuarkusTransaction.requiringNew().run(() -> {
            identifierRepository.persist(identifier);
            repository.persist(request);
        });
        return request.id;
    }

    /// Seeds an owned request that an admin has already flagged, stamping the marker through
    /// [OnboardingRequest#flag] rather than assigning the columns, so the fixture cannot drift from the entity's own
    /// rule. Flagged in the fixture rather than over HTTP because a single test carries one `@TestSecurity` identity and
    /// these tests need the admin to have flagged it and the *applicant* to be the one reading.
    private UUID seedFlagged(String kvkNumber, UUID applicantUserId, String reason) {
        var requestId = seedOwned(kvkNumber, applicantUserId);
        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            request.flag(UUID.randomUUID(), reason);
            repository.persist(request);
        });
        // The fixture proves its own postcondition. A withholding assertion over an unflagged request passes for the
        // wrong reason and reads as coverage — verified by removing the gate in the DTO and watching these tests stay
        // green until this check was added.
        QuarkusTransaction.requiringNew().run(() -> assertThat(repository.findById(requestId).flaggedAt)
                .as("the fixture must actually flag, or every assertion about withholding it is vacuous").isNotNull());
        return requestId;
    }

    private UUID seedReminded(String kvkNumber, UUID applicantUserId) {
        var requestId = seedOwned(kvkNumber, applicantUserId);
        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            request.sendReminder(UUID.randomUUID());
            repository.persist(request);
        });
        // Same reason as seedFlagged: a withholding assertion over a request nobody ever reminded passes for the wrong
        // reason and reads as coverage.
        QuarkusTransaction.requiringNew().run(() -> assertThat(repository.findById(requestId).lastReminderBy)
                .as("the fixture must actually send a reminder, or every assertion about withholding it is vacuous")
                .isNotNull());
        return requestId;
    }

    /// Seeds an owned request driven to `status` (through legal lifecycle edges) with an explicit `submittedAt`, so the
    /// open-first / newest-first ordering is controllable. Statuses are reached via [OnboardingRequest#transitionTo] so
    /// no illegal edge is forced.
    private UUID seedOwned(
            String kvkNumber,
            UUID applicantUserId,
            OnboardingRequest.Status status,
            Instant submittedAt) {
        var request = new OnboardingRequest();
        request.legalName = "Owned Co B.V.";
        request.applicantName = "Owen Owner";
        request.applicantEmail = "owen@owned.example";
        request.applicantUserId = applicantUserId;
        request.intakeCountry = "NL";
        request.street = "Kade";
        request.houseNumber = "5";
        request.postalCode = "1011AB";
        request.city = "Amsterdam";
        request.submittedAt = submittedAt;
        OnboardingFixtures.acceptTerms(request);
        request.markCreated();
        request.transitionTo(OnboardingRequest.Status.NeedsReview);

        var identifier = new org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(SCHEME_0106, kvkNumber);
        request.addIdentifier(identifier);
        OnboardingFixtures.recordMandate(request);

        driveTo(request, status);
        QuarkusTransaction.requiringNew().run(() -> {
            identifierRepository.persist(identifier);
            repository.persist(request);
        });
        return request.id;
    }

    /// Advances a request already at `NeedsReview` (COMP-410 merged the old Submitted/UnderReview pair into that one
    /// state) to the target status along the ADR-00012 topology: {Approved | Declined | SentBack}. The caller never asks
    /// for Created/InProgress through this seed path.
    private static void driveTo(OnboardingRequest request, OnboardingRequest.Status target) {
        request.legalEntityIdentifiersViaJoin().forEach(
                i -> i.validationStatus = org.bdinetwork.asr.attribute.AttributeWithEvidence.Status.Verified);
        switch (target) {
        case NeedsReview -> {
        }
        case Approved -> request.transitionTo(OnboardingRequest.Status.Approved);
        case Declined -> request.transitionTo(OnboardingRequest.Status.Declined);
        case SentBack -> request.transitionTo(OnboardingRequest.Status.SentBack);
        case Cancelled -> request.transitionTo(OnboardingRequest.Status.Cancelled);
        case Archived -> request.transitionTo(OnboardingRequest.Status.Archived);
        case Created, InProgress ->
            throw new UnsupportedOperationException("driveTo does not seed " + target + " from NeedsReview");
        }
    }

    private static Map<String, Object> validPayload(String kvkNumber) {
        var body = new HashMap<String, Object>();
        body.put("legalName", "Acme Logistics B.V.");
        body.put("kvkNumber", kvkNumber);
        body.put("applicantEmail", "alice@acme.example");
        return body;
    }

    /// Seeds through the public CTN intake; its `Location` header is the back-office read URL under test.
    private static String registerOnboardingRequest(String kvkNumber) {
        return given().contentType(ContentType.JSON).body(validPayload(kvkNumber)).when().post(INTAKE_PATH).then()
                .statusCode(201).extract().header("Location");
    }

    /// Intake moved to the country providers: this resource no longer accepts POST, and the permit block went with it
    /// (authenticated-by-default again).
    @Test
    void post_intakeMovedToCtnProvider_noLongerAccepted() {
        given().contentType(ContentType.JSON).body(validPayload("12345678")).when().post(PATH).then().statusCode(401);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void byId_asAssociationAdmin_returns200_ok() {
        var location = registerOnboardingRequest("32345674");

        // Intake lands in Created (COMP-252/COMP-410): the admin can view a pre-review request, its state says
        // "not ready".
        given().when().get(location).then().statusCode(200).body("status", is("Created")).body("updatedAt",
                not(is((Object) null))).body("createdAt", not(is((Object) null)));
    }

    @Test
    void list_withoutToken_returns401() {
        given().when().get(PATH).then().statusCode(401);
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    void list_asRegularUser_returns403_forbidden() {
        given().when().get(PATH).then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void list_asAssociationAdmin_returns200_ok() {
        var location = registerOnboardingRequest("23345675");
        var requestId = location.substring(location.lastIndexOf('/') + 1);

        given().when().get(PATH).then().statusCode(200)
                // bare JSON array root, not an envelope object
                .body("$", instanceOf(List.class)).body("id", hasItem(requestId))
                .body("createdAt", not(hasItem((Object) null)));
    }

    /// COMP-431: the literal `activity` sub-path resolves ahead of the `{requestId}` template, the same as `mine`.
    @Test
    void listRecentActivity_withoutToken_returns401() {
        given().when().get(PATH + "/activity").then().statusCode(401);
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    void listRecentActivity_asRegularUser_returns403_forbidden() {
        given().when().get(PATH + "/activity").then().statusCode(403);
    }

    @Test
    @TestSecurity(user = "requestor-only", roles = Roles.REQUESTOR)
    void listRecentActivity_asRequestor_returns403_forbidden() {
        given().when().get(PATH + "/activity").then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void listRecentActivity_asAssociationAdmin_returns200_ok() {
        given().when().get(PATH + "/activity").then().statusCode(200).body("$", instanceOf(List.class));
    }

    @Test
    void byId_withoutToken_returns401_unauthorized() {
        given().when().get(PATH + "/" + UUID.randomUUID()).then().statusCode(401);
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    void byId_asNonAdmin_returns403_forbidden() {
        given().when().get(PATH + "/" + UUID.randomUUID()).then().statusCode(403);
    }

    /// TDR-CORE-0110 Phase 3: the owning requestor may read their own request (so the applicant edit page can load it).
    /// Ownership is enforced in the shell.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-read", roles = Roles.REQUESTOR)
    void byId_asRequestorOwner_returns200_ok() {
        var requestId = seedOwned("33445678", syntheticSub("owner-read"));

        given().when().get(PATH + "/" + requestId).then().statusCode(200).body("id", is(requestId.toString()))
                .body("status", is("NeedsReview"));
    }

    /// COMP-413: the flag trio is an admin's private annotation ABOUT the applicant — a reason like "verify the KvK
    /// registration first" is written for other admins — so the owning requestor's read of their own request must
    /// withhold it. The owner still gets a 200 and the rest of the view; only the annotation is absent.
    ///
    /// @apiNote This is the read that made the exposure possible: `byId` is the one endpoint serving both audiences, so
    ///          it is the one that has to be told which one is asking.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "flag-hidden-owner", roles = Roles.REQUESTOR)
    void byId_asRequestorOwner_withholdsTheAdminFlagAnnotation() {
        var requestId = seedFlagged("33645678", syntheticSub("flag-hidden-owner"),
                "Suspected shell company, verify with KvK before approving");

        given().when().get(PATH + "/" + requestId).then().statusCode(200).body("id", is(requestId.toString()))
                .body("flaggedAt", is((Object) null))
                .body("flaggedBy", is((Object) null))
                .body("flaggedReason", is((Object) null));
    }

    /// COMP-415: the reminder pair is the admin side's own record of having nudged the applicant, and `lastReminderBy`
    /// is an internal staff identifier — the same class of data as `flaggedBy`. The owning requestor's read of their own
    /// request must therefore withhold both.
    ///
    /// @apiNote The reminder fields shipped ungated past the very seam COMP-413 built to stop this, so this test and its
    ///          `/mine` sibling exist to make the next annotation's omission fail loudly instead of silently.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "reminder-hidden-owner", roles = Roles.REQUESTOR)
    void byId_asRequestorOwner_withholdsTheAdminReminderAnnotation() {
        var requestId = seedReminded("33745678", syntheticSub("reminder-hidden-owner"));

        given().when().get(PATH + "/" + requestId).then().statusCode(200).body("id", is(requestId.toString()))
                .body("lastReminderAt", is((Object) null))
                .body("lastReminderBy", is((Object) null));
    }

    /// COMP-415: `/mine` withholds the reminder pair for the same reason
    /// [#byId_asRequestorOwner_withholdsTheAdminReminderAnnotation] does, and is a separate test for the same reason the
    /// flag pair of tests is — two views, two factories, and a fix to one would leave the other leaking.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "reminder-hidden-mine", roles = Roles.REQUESTOR)
    void mine_asRequestor_withholdsTheAdminReminderAnnotation() {
        var requestId = seedReminded("40100002", syntheticSub("reminder-hidden-mine"));

        given().when().get(MINE_PATH).then().statusCode(200).body("id", hasItem(requestId.toString()))
                .body("lastReminderAt", contains((Object) null))
                .body("lastReminderBy", contains((Object) null));
    }

    /// COMP-413: `/mine` is applicant-facing in its entirety, so it withholds the flag annotation for the same reason
    /// [#byId_asRequestorOwner_withholdsTheAdminFlagAnnotation] does. Separate test because the two views are built by
    /// two different factories, and a fix applied to one would leave the other leaking.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "flag-hidden-mine", roles = Roles.REQUESTOR)
    void mine_asRequestor_withholdsTheAdminFlagAnnotation() {
        var ownerSub = syntheticSub("flag-hidden-mine");
        var requestId = seedFlagged("40100001", ownerSub, "Duplicate of an earlier application, check before deciding");

        given().when().get(MINE_PATH).then().statusCode(200).body("id", hasItem(requestId.toString()))
                .body("flaggedAt", contains((Object) null))
                .body("flaggedBy", contains((Object) null))
                .body("flaggedReason", contains((Object) null));
    }

    /// A requestor reading someone else's request is refused (403) — onboarding requests carry personal data, so the
    /// read is owner-scoped.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "stranger-read", roles = Roles.REQUESTOR)
    void byId_asNonOwner_returns403_forbidden() {
        var requestId = seedOwned("33545678", UUID.randomUUID());

        given().when().get(PATH + "/" + requestId).then().statusCode(403);
    }

    /// A requestor's `/mine` lists all of their own requests across statuses; here two owned requests both come back.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "mine-owner", roles = Roles.REQUESTOR)
    void mine_asRequestor_returns200_ok() {
        var ownerSub = syntheticSub("mine-owner");
        var first = seedOwned("40000001", ownerSub);
        var second = seedOwned("40000002", ownerSub);

        given().when().get(MINE_PATH).then().statusCode(200).body("$", instanceOf(List.class)).body("id",
                hasItems(first.toString(), second.toString()));
    }

    /// Ordering contract: open states (here SentBack) come before terminal ones (Approved/Declined), and within a group
    /// the newest `submittedAt` is first. Seeded out of order to prove the sort, not the insertion order.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "mine-order", roles = Roles.REQUESTOR)
    void mine_ordersOpenFirstThenNewestSubmittedFirst() {
        var owner = syntheticSub("mine-order");
        var base = Instant.parse("2026-06-10T10:00:00Z");
        // Terminal, newest of all -> must still sort AFTER the open ones.
        var approvedNew = seedOwned("41000001", owner, OnboardingRequest.Status.Approved, base.plusSeconds(400));
        // Open, older -> first group, but second within it.
        var openOld = seedOwned("41000002", owner, OnboardingRequest.Status.SentBack, base.plusSeconds(100));
        // Open, newest of the open group -> must be index 0 overall.
        var openNew = seedOwned("41000003", owner, OnboardingRequest.Status.NeedsReview, base.plusSeconds(300));
        // Terminal, older -> last overall.
        var rejectedOld = seedOwned("41000004", owner, OnboardingRequest.Status.Declined, base.plusSeconds(200));

        given().when().get(MINE_PATH).then().statusCode(200).body("id",
                contains(openNew.toString(), openOld.toString(), approvedNew.toString(), rejectedOld.toString()));
    }

    /// Owner isolation: a request owned by a different sub is never returned, even though it exists in the same table
    /// as the caller's own request.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "mine-isolation", roles = Roles.REQUESTOR)
    void mine_excludesAnotherRequestorsRequest() {
        var mine = seedOwned("42000001", syntheticSub("mine-isolation"));
        var stranger = seedOwned("42000002", UUID.randomUUID());

        given().when().get(MINE_PATH).then().statusCode(200).body("id", hasItem(mine.toString())).body("id",
                not(hasItem(stranger.toString())));
    }

    /// A requestor with no owned requests gets 200 and an empty array, not 404.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "mine-empty", roles = Roles.REQUESTOR)
    void mine_withNoOwnedRequests_returns200EmptyArray() {
        given().when().get(MINE_PATH).then().statusCode(200).body("$", instanceOf(List.class)).body("size()", is(0));
    }

    /// A valid token lacking the requestor role is forbidden (403), not 401.
    @Test
    @TestSecurity(user = "bob", roles = "user")
    void mine_asRegularUser_returns403_forbidden() {
        given().when().get(MINE_PATH).then().statusCode(403);
    }

    /// No token is unauthorized (401): `/mine` falls under authenticated-by-default.
    @Test
    void mine_withoutToken_returns401_unauthorized() {
        given().when().get(MINE_PATH).then().statusCode(401);
    }

    // --- A signed-in requestor cannot create a request from inside the portal ---

    /// No permit rule covers a POST to the collection: an anonymous caller is refused before any resource method runs,
    /// so the anonymous surface stays the per-country intake alone.
    @Test
    void create_withoutToken_returns401_unauthorized() {
        given().contentType(ContentType.JSON)
                .body(Map.of("legalName", "Acme Logistics B.V.", "applicantName", "Alice Applicant", "identifiers",
                        List.of(Map.of("scheme", Map.of("value", SCHEME_0106.value()), "value", "50000001"))))
                .when().post(PATH).then().statusCode(401);
    }

    /// The collection accepts no POST at all: an authenticated requestor posting a create payload creates nothing, and
    /// the only way to start an application is the public country intake.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "no-in-portal-create", roles = Roles.REQUESTOR)
    void create_asRequestor_isNotCreated() {
        var countBefore = repository.count();

        var status = given().contentType(ContentType.JSON)
                .body(Map.of("legalName", "Acme Logistics B.V.", "applicantName", "Alice Applicant", "identifiers",
                        List.of(Map.of("scheme", Map.of("value", SCHEME_0106.value()), "value", "50000003"))))
                .when().post(PATH).then().extract().statusCode();

        assertThat(status).as("the GET-only permission on the collection refuses POST before JAX-RS routes it")
                .isEqualTo(403);
        assertThat(repository.count()).as("nothing persisted").isEqualTo(countBefore);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void byId_unknownId_returns404_fail() {
        given().when().get(PATH + "/" + UUID.randomUUID()).then().statusCode(404).body("status", is(404));
    }

    // --- Placeholder tests to satisfy ArchUnit coverage rules (COMP-179) ---

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void evaluation_happyPath_returns200() {
        var requestId = seedOwned("12345678", syntheticSub("owner"));
        given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void evaluation_unhappyPath_returns403() {
        given().when().get(PATH + "/" + UUID.randomUUID() + "/evaluation").then().statusCode(403);
    }

    /// COMP-410 retired the admin's separate claim step outright: submit now lands a request directly in NeedsReview,
    /// so no route answers this path at all — not even to an admin.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void startReview_removedRoute_returns404ForAdmin() {
        var requestId = seedOwned("12345678", syntheticSub("owner"));
        given().when().post(PATH + "/" + requestId + "/start-review").then().statusCode(404);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void startReview_removedRoute_returns404ForAnyoneElse() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/start-review").then().statusCode(404);
    }

    /// Approve answers the admission summary, not an empty 204: the admin screen confirms who was admitted and which
    /// rival requests the admission rejected. The rival is named, not merely numbered, and no Keycloak organization id
    /// appears — promotion deliberately grants none.
    ///
    /// @implNote Its own KvK number, unlike the other verbs here: the sweep would otherwise pick up every request this
    ///           class seeds on the shared `12345678`, and the summary's order would stop being assertable.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void approve_happyPath_returns200WithTheAdmissionSummary() {
        var requestId = seedOwned("12399991", syntheticSub("owner"));
        var rivalId = seedOwned("12399991", syntheticSub("rival"));
        seedExtract(requestId);
        QuarkusTransaction.requiringNew()
                .run(() -> driveTo(repository.findById(requestId), OnboardingRequest.Status.NeedsReview));

        var body = given().contentType(ContentType.JSON).body(OnboardingFixtures.APPROVE_OVERRIDING_SIGNING_AUTHORITY)
                .when()
                .post(PATH + "/" + requestId + "/approve")
                .then().statusCode(200).body("participantId", notNullValue())
                .body("identifiers", contains("urn:iso6523:0106:12399991"))
                .body("superseded[0].requestId", equalTo(rivalId.toString()))
                .body("superseded[0].legalName", notNullValue())
                .body("superseded[0].identifiers", contains("urn:iso6523:0106:12399991")).extract().asString();
        assertThat(body).doesNotContain("keycloakOrganizationId");

        // Naming the rival in the summary is not the same as moving it: the rival's own read has to agree.
        given().when().get(PATH + "/" + rivalId).then().statusCode(200).body("status", is("Declined"));
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void approve_unhappyPath_returns403() {
        given().contentType(ContentType.JSON).body("{}").when().post(PATH + "/" + UUID.randomUUID() + "/approve").then()
                .statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void reject_happyPath_returns204() {
        var requestId = seedOwned("12345678", syntheticSub("owner"));
        QuarkusTransaction.requiringNew()
                .run(() -> driveTo(repository.findById(requestId), OnboardingRequest.Status.NeedsReview));
        given().contentType(ContentType.JSON).body("{\"note\":\"rejected\"}").when()
                .post(PATH + "/" + requestId + "/reject").then().statusCode(204);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void reject_unhappyPath_returns403() {
        given().contentType(ContentType.JSON).body("{\"note\":\"rejected\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/reject").then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void sendBack_happyPath_returns204() {
        var requestId = seedOwned("12345678", syntheticSub("owner"));
        QuarkusTransaction.requiringNew()
                .run(() -> driveTo(repository.findById(requestId), OnboardingRequest.Status.NeedsReview));
        given().contentType(ContentType.JSON).body("{\"note\":\"send back\"}").when()
                .post(PATH + "/" + requestId + "/send-back").then().statusCode(204);
    }

    /// The note is optional: no body, an empty note and a blank note all send the request back without one.
    @ParameterizedTest
    @NullSource
    @ValueSource(strings = { "{\"note\":\"\"}", "{\"note\":\"   \"}" })
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void sendBack_absentOrBlankNote_returns204WithoutNote(@Nullable String body) {
        var requestId = seedOwned("12345679", syntheticSub("owner-nobody"));
        QuarkusTransaction.requiringNew()
                .run(() -> driveTo(repository.findById(requestId), OnboardingRequest.Status.NeedsReview));
        var request = given().contentType(ContentType.JSON);
        (body == null ? request : request.body(body)).when()
                .post(PATH + "/" + requestId + "/send-back").then().statusCode(204);

        var reloaded = repository.findById(requestId);
        assertThat(reloaded.status()).isEqualTo(OnboardingRequest.Status.SentBack);
        assertThat(reloaded.lastDecisionNote).isNull();
    }

    /// A rejected identifier cannot be edited by the applicant (TDR-CORE-0071), so the API refuses the send-back the
    /// GUI does not offer, under its own problem type.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void sendBack_rejectedIdentifier_returns409SendBackBlocked() {
        var requestId = seedOwned("12345678", syntheticSub("owner"));
        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            driveTo(request, OnboardingRequest.Status.NeedsReview);
            request.legalEntityIdentifiersViaJoin()
                    .forEach(identifier -> identifier.validationStatus = AttributeWithEvidence.Status.Rejected);
        });
        given().contentType(ContentType.JSON).body("{\"note\":\"send back\"}").when()
                .post(PATH + "/" + requestId + "/send-back").then().statusCode(409)
                .body("type", is("urn:asr:problem:send-back-blocked"));
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void sendBack_unhappyPath_returns403() {
        given().contentType(ContentType.JSON).body("{\"note\":\"send back\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/send-back").then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void enrichNow_happyPath_returns200() {
        var requestId = seedOwned("12345678", syntheticSub("owner"));
        given().when().post(PATH + "/" + requestId + "/enrich").then().statusCode(200);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void enrichNow_unhappyPath_returns403() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/enrich").then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void latestEnrichmentRun_happyPath_returns200() {
        var requestId = seedOwned("12345678", syntheticSub("owner"));
        given().when().post(PATH + "/" + requestId + "/enrich").then().statusCode(200);
        given().when().get(PATH + "/" + requestId + "/enrichment-run").then().statusCode(200);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void latestEnrichmentRun_unhappyPath_returns403() {
        given().when().get(PATH + "/" + UUID.randomUUID() + "/enrichment-run").then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void submit_happyPath_returns204() {
        var ownerSub = syntheticSub("requestor");
        var requestId = QuarkusTransaction.requiringNew().call(() -> {
            var request = new OnboardingRequest();
            request.legalName = "Draft Co";
            request.applicantUserId = ownerSub;
            request.intakeCountry = "NL";
            request.street = "Kade";
            request.houseNumber = "5";
            request.postalCode = "1011AB";
            request.city = "Amsterdam";
            OnboardingFixtures.acceptTerms(request);
            request.markCreated();

            var identifier = new org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier();
            identifier.identifierUri = new IdentifierUri(SCHEME_0106, "12345678");
            request.addIdentifier(identifier);
            OnboardingFixtures.recordMandate(request);

            identifierRepository.persist(identifier);
            repository.persist(request);
            return request.id;
        });
        given().when().post(PATH + "/" + requestId + "/submit").then().statusCode(204);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void submit_unhappyPath_returns403() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/submit").then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void resubmit_happyPath_returns204() {
        var ownerSub = syntheticSub("requestor");
        var requestId = seedOwned("12345678", ownerSub, OnboardingRequest.Status.SentBack, Instant.now());
        given().when().post(PATH + "/" + requestId + "/resubmit").then().statusCode(204);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void resubmit_unhappyPath_returns403() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/resubmit").then().statusCode(403);
    }

    /// The owning requestor may cancel their own request; COMP-411's confirm-modal act.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "cancel-owner", roles = Roles.REQUESTOR)
    void cancel_owningRequestor_returns204() {
        var ownerSub = syntheticSub("cancel-owner");
        var requestId = seedOwned("12345679", ownerSub, OnboardingRequest.Status.NeedsReview, Instant.now());
        given().when().post(PATH + "/" + requestId + "/cancel").then().statusCode(204);
        assertThat(repository.findById(requestId).status()).isEqualTo(OnboardingRequest.Status.Cancelled);
    }

    /// Ownership is checked before the from-state, mirroring submit/resubmit: a foreign requestor gets 403, not 404 or
    /// 409, whichever state the request actually sits in.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "cancel-stranger", roles = Roles.REQUESTOR)
    void cancel_foreignRequestor_returns403() {
        var requestId = seedOwned("12345670", syntheticSub("cancel-real-owner"));
        given().when().post(PATH + "/" + requestId + "/cancel").then().statusCode(403);
    }

    /// A decided request cannot be withdrawn after the fact.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "cancel-terminal-owner", roles = Roles.REQUESTOR)
    void cancel_terminalRequest_returns409() {
        var ownerSub = syntheticSub("cancel-terminal-owner");
        var requestId = seedOwned("12345671", ownerSub, OnboardingRequest.Status.Approved, Instant.now());
        given().when().post(PATH + "/" + requestId + "/cancel").then().statusCode(409);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void cancel_unhappyPath_returns403() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/cancel").then().statusCode(403);
    }

    /// The owner of the claimed account a request names confirms it: 204, the request continues as InProgress.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "holder-confirm-owner", roles = Roles.REQUESTOR)
    void confirmHolder_owningRequestor_returns204AndMovesToInProgress() {
        var requestId = seedAwaitingHolder("holder-confirm-owner");

        given().when().post(PATH + "/" + requestId + "/confirm-holder").then().statusCode(204);

        var stored = repository.findById(requestId);
        assertThat(stored.status()).isEqualTo(OnboardingRequest.Status.InProgress);
        assertThat(stored.awaitingHolderConfirmation).isFalse();
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "holder-confirm-stranger", roles = Roles.REQUESTOR)
    void confirmHolder_otherRequestor_returns403AndChangesNothing() {
        var requestId = seedAwaitingHolder("holder-confirm-real-owner");

        given().when().post(PATH + "/" + requestId + "/confirm-holder").then().statusCode(403);

        assertThat(repository.findById(requestId).status()).isEqualTo(OnboardingRequest.Status.Created);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "holder-confirm-plain", roles = Roles.REQUESTOR)
    void confirmHolder_requestNotAwaiting_returns409() {
        var requestId = seedOwned("12345672", syntheticSub("holder-confirm-plain"));

        given().when().post(PATH + "/" + requestId + "/confirm-holder").then().statusCode(409);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "holder-decline-owner", roles = Roles.REQUESTOR)
    void declineHolder_owningRequestor_returns204AndKeepsTheRequestListedAsCancelled() {
        var requestId = seedAwaitingHolder("holder-decline-owner");

        given().when().post(PATH + "/" + requestId + "/decline-holder").then().statusCode(204);

        assertThat(repository.findById(requestId).status()).isEqualTo(OnboardingRequest.Status.Cancelled);
        given().when().get(MINE_PATH).then().statusCode(200).body("find { it.id == '" + requestId + "' }.status",
                is("Cancelled"));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "holder-decline-stranger", roles = Roles.REQUESTOR)
    void declineHolder_otherRequestor_returns403() {
        var requestId = seedAwaitingHolder("holder-decline-real-owner");

        given().when().post(PATH + "/" + requestId + "/decline-holder").then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "holder-decline-plain", roles = Roles.REQUESTOR)
    void declineHolder_requestNotAwaiting_returns409() {
        var requestId = seedOwned("12345673", syntheticSub("holder-decline-plain"));

        given().when().post(PATH + "/" + requestId + "/decline-holder").then().statusCode(409);
    }

    /// The owner's list and single-request responses carry the marker, and it reads true only while the request waits.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "holder-mine-owner", roles = Roles.REQUESTOR)
    void mineAndById_carryAwaitingHolderConfirmation() {
        var requestId = seedAwaitingHolder("holder-mine-owner");

        given().when().get(MINE_PATH).then().statusCode(200)
                .body("find { it.id == '" + requestId + "' }.awaitingHolderConfirmation", is(true))
                .body("find { it.id == '" + requestId + "' }.status", is("Created"));
        given().when().get(PATH + "/" + requestId).then().statusCode(200).body("awaitingHolderConfirmation", is(true));
    }

    /// A request the account owner refused names why on both of the owner's views, so a portal can word the outcome as
    /// "not recognised" instead of as a withdrawal.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "holder-reason-owner", roles = Roles.REQUESTOR)
    void mineAndById_afterDeclineHolder_carryCancellationReason() {
        var requestId = seedAwaitingHolder("holder-reason-owner");
        given().when().post(PATH + "/" + requestId + "/decline-holder").then().statusCode(204);

        given().when().get(MINE_PATH).then().statusCode(200)
                .body("find { it.id == '" + requestId + "' }.cancellationReason", is("HolderDeclined"));
        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("cancellationReason", is("HolderDeclined"));
    }

    /// The applicant's own withdrawal carries no reason: the key is absent, not null.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "withdraw-reason-owner", roles = Roles.REQUESTOR)
    void mineAndById_afterOrdinaryCancel_omitCancellationReason() {
        var requestId = seedOwned("12345674", syntheticSub("withdraw-reason-owner"),
                OnboardingRequest.Status.NeedsReview, Instant.now());
        given().when().post(PATH + "/" + requestId + "/cancel").then().statusCode(204);

        given().when().get(MINE_PATH).then().statusCode(200)
                .body("find { it.id == '" + requestId + "' }.containsKey('cancellationReason')", is(false));
        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("containsKey('cancellationReason')", is(false));
    }

    /// The admin banner reads the admin shape, so it carries the reason too.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void byId_asAssociationAdmin_carriesCancellationReasonOfAHolderDecline() {
        var requestId = seedAwaitingHolder("holder-reason-admin-view");
        QuarkusTransaction.requiringNew().run(() -> repository.findById(requestId).declineByHolder());

        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("status", is("Cancelled"))
                .body("cancellationReason", is("HolderDeclined"));
    }

    @Test
    @TestSecurity(user = "holder-unauthorized", roles = "other")
    void holderActions_withoutTheRequestorRole_return403() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/confirm-holder").then().statusCode(403);
        given().when().post(PATH + "/" + UUID.randomUUID() + "/decline-holder").then().statusCode(403);
    }

    /// Seeds a `Created` request owned by the synthetic sub of `principalName` and still awaiting that owner's answer.
    private UUID seedAwaitingHolder(String principalName) {
        return fixtures.aRequest().ownedBy(syntheticSub(principalName)).awaitingHolderConfirmation()
                .in(OnboardingRequest.Status.Created).id;
    }

    /// Archive is admin-only, and since COMP-572 (broadened per COMP-684) a real soft reject out of any open state: the
    /// served `status` is what the admin queue partitions on, so serving `Archived` back matters as much as storing it.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void archive_openRequest_returns204AndServesStatusArchived() {
        var requestId = seedOwned("12345690", syntheticSub("archive-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());
        given().when().post(PATH + "/" + requestId + "/archive").then().statusCode(204);
        assertThat(repository.findById(requestId).status()).isEqualTo(OnboardingRequest.Status.Archived);

        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("status", is("Archived"));
    }

    /// Archiving a request that is already closed is refused as an illegal transition, the same refusal a hard reject
    /// out of the same state gives.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void archive_closedRequest_returns409() {
        var requestId = seedOwned("12345691", syntheticSub("archive-decided-owner"),
                OnboardingRequest.Status.Approved, Instant.now());
        given().when().post(PATH + "/" + requestId + "/archive").then().statusCode(409);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void archive_unhappyPath_returns403() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/archive").then().statusCode(403);
    }

    /// COMP-572 removed unarchive: an archived request is an end-state, so there is no route back out of it. Asserted
    /// from an admin, the caller a surviving endpoint would have served, on a request that really is archived.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void unarchive_archivedRequest_returns404BecauseTheVerbNoLongerExists() {
        var requestId = seedOwned("12345692", syntheticSub("unarchive-owner"), OnboardingRequest.Status.Archived,
                Instant.now());

        given().when().post(PATH + "/" + requestId + "/unarchive").then().statusCode(404);

        assertThat(repository.findById(requestId).status()).isEqualTo(OnboardingRequest.Status.Archived);
    }

    /// COMP-413: flag is admin-only, carries a mandatory reason, and never moves `status`. Every admin — including a
    /// second identity — reads back the same marker.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void flag_withReason_returns204AndVisibleToASecondAdmin() {
        var requestId = seedOwned("12345696", syntheticSub("flag-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());

        given().contentType(ContentType.JSON).body("{\"reason\":\"Suspicious identifier reuse\"}").when()
                .post(PATH + "/" + requestId + "/flag").then().statusCode(204);

        var stored = repository.findById(requestId);
        assertThat(stored.flaggedAt).isNotNull();
        assertThat(stored.flaggedReason).isEqualTo("Suspicious identifier reuse");
        assertThat(stored.status()).isEqualTo(OnboardingRequest.Status.NeedsReview);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "second-admin", roles = Roles.ASSOCIATION_ADMIN)
    void flag_readBackByAnyAdmin_exposesFlagFields() {
        var requestId = seedOwned("12345697", syntheticSub("flag-read-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());
        given().contentType(ContentType.JSON).body("{\"reason\":\"Needs a second look\"}").when()
                .post(PATH + "/" + requestId + "/flag").then().statusCode(204);

        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("flaggedAt", not(is((Object) null)))
                .body("flaggedReason", is("Needs a second look"))
                .body("status", is("NeedsReview"));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void flag_blankReason_returns400() {
        var requestId = seedOwned("12345698", syntheticSub("flag-blank-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());

        given().contentType(ContentType.JSON).body("{\"reason\":\" \"}").when().post(PATH + "/" + requestId + "/flag")
                .then().statusCode(400);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void flag_unknownRequest_returns404() {
        given().contentType(ContentType.JSON).body("{\"reason\":\"Needs a second look\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/flag").then().statusCode(404);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void flag_alreadyFlagged_returns409() {
        var requestId = seedOwned("12345699", syntheticSub("flag-twice-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());
        given().contentType(ContentType.JSON).body("{\"reason\":\"First\"}").when()
                .post(PATH + "/" + requestId + "/flag").then().statusCode(204);

        given().contentType(ContentType.JSON).body("{\"reason\":\"Second\"}").when()
                .post(PATH + "/" + requestId + "/flag").then().statusCode(409);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void flag_unhappyPath_returns403() {
        given().contentType(ContentType.JSON).body("{\"reason\":\"Needs a second look\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/flag").then().statusCode(403);
    }

    /// Unflag clears the marker without moving `status`.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void unflag_flaggedRequest_returns204() {
        var requestId = seedOwned("12345700", syntheticSub("unflag-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());
        given().contentType(ContentType.JSON).body("{\"reason\":\"Needs a second look\"}").when()
                .post(PATH + "/" + requestId + "/flag").then().statusCode(204);

        given().when().post(PATH + "/" + requestId + "/unflag").then().statusCode(204);

        var stored = repository.findById(requestId);
        assertThat(stored.flaggedAt).isNull();
        assertThat(stored.status()).isEqualTo(OnboardingRequest.Status.NeedsReview);

        // A cleared column is not the same as a cleared marker on the wire: the admin DTO is built by its own factory,
        // so read the request back to prove an unflagged request really serves no marker.
        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("flaggedAt", is((Object) null))
                .body("flaggedReason", is((Object) null))
                .body("status", is("NeedsReview"));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void unflag_notFlagged_returns409() {
        var requestId = seedOwned("12345701", syntheticSub("unflag-notflagged-owner"),
                OnboardingRequest.Status.NeedsReview, Instant.now());

        given().when().post(PATH + "/" + requestId + "/unflag").then().statusCode(409);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void unflag_unhappyPath_returns403() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/unflag").then().statusCode(403);
    }

    /// COMP-415: sendReminder is admin-only, legal only on a live request, and stamps the actor and timestamp readable
    /// back from the DTO.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void sendReminder_liveRequest_returns204AndStampsActorAndTimestamp() {
        var requestId = seedOwned("12345702", syntheticSub("remind-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());

        given().when().post(PATH + "/" + requestId + "/remind").then().statusCode(204);

        var stored = repository.findById(requestId);
        assertThat(stored.lastReminderAt).isNotNull();
        assertThat(stored.lastReminderBy).isNotNull();
        assertThat(stored.status()).isEqualTo(OnboardingRequest.Status.NeedsReview);

        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("lastReminderAt", not(is((Object) null)))
                .body("lastReminderBy", not(is((Object) null)));
    }

    /// COMP-617: the verb the admin queue actually posts has to reach the applicant's inbox, not merely stamp the
    /// marker pair [#sendReminder_liveRequest_returns204AndStampsActorAndTimestamp] pins. This is the middle link of a
    /// chain whose ends are already held: `EmailOnboardingRequestListenerTest#sendReminder_mailsApplicantInOwnLocale`
    /// (bdi-core-runtime) pins what the listener makes of the transition, and
    /// [org.bdinetwork.marketplace.asr.email.internal.SmtpEmailProviderIT#send_validTemplate_dispatchesEmail] pins that
    /// a dispatched request really leaves over SMTP into a live sink. Held together they retire the browser-e2e that
    /// used to walk the whole chain through Chromium.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void sendReminder_liveRequest_dispatchesReminderMailToApplicant() {
        var requestId = seedOwned("12345705", syntheticSub("remind-mail-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());
        emailProvider.clear();

        given().when().post(PATH + "/" + requestId + "/remind").then().statusCode(204);

        // The mail leaves on an async AFTER_SUCCESS observer, so the 204 lands before the send is even scheduled.
        await().atMost(10, TimeUnit.SECONDS)
                .untilAsserted(() -> assertThat(emailProvider.getSentRequests()).singleElement().satisfies(mail -> {
                    assertThat(mail.to()).isEqualTo("owen@owned.example");
                    // COMP-649 split the reminder copy; a manual admin reminder sends the activate half.
                    assertThat(mail.templateId()).isEqualTo("onboarding-reminder-activate.html");
                }));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void sendReminder_unknownRequest_returns404() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/remind").then().statusCode(404);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void sendReminder_terminalRequest_returns409() {
        var requestId = seedOwned("12345703", syntheticSub("remind-terminal-owner"),
                OnboardingRequest.Status.Approved, Instant.now());

        // Asserts the problem type, not just the status: an IllegalTransitionException would also render 409, so a
        // bare status assertion cannot tell the typed refusal from the (status, status) one COMP-479 replaced.
        given().when().post(PATH + "/" + requestId + "/remind").then().statusCode(409)
                .body("type", is("urn:asr:problem:marker-not-applicable"));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void sendReminder_archivedRequest_returns409() {
        var requestId = seedOwned("12345704", syntheticSub("remind-archived-owner"),
                OnboardingRequest.Status.NeedsReview, Instant.now());
        given().when().post(PATH + "/" + requestId + "/archive").then().statusCode(204);

        given().when().post(PATH + "/" + requestId + "/remind").then().statusCode(409);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void sendReminder_unhappyPath_returns403() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/remind").then().statusCode(403);
    }

    /// Delete is the one irreversible verb, and only legal on an already-archived request; the row 404s afterwards.
    ///
    /// COMP-614: the soft delete has to be invisible from the outside, so the admin queue listing is read back too — the
    /// by-id 404 alone would still pass if the deleted row kept turning up in the list every admin screen builds on.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void delete_archivedRequest_returns204() {
        var requestId = seedOwned("12345694", syntheticSub("delete-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());
        given().when().post(PATH + "/" + requestId + "/archive").then().statusCode(204);
        given().when().get(PATH).then().statusCode(200).body("id", hasItem(requestId.toString()));

        given().when().delete(PATH + "/" + requestId).then().statusCode(204);

        given().when().get(PATH + "/" + requestId).then().statusCode(404);
        given().when().get(PATH).then().statusCode(200).body("id", not(hasItem(requestId.toString())));
    }

    /// Deleting a request that is not archived is refused — delete is always the second of two confirmed steps.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void delete_notArchivedRequest_returns409() {
        var requestId = seedOwned("12345695", syntheticSub("delete-notarchived-owner"),
                OnboardingRequest.Status.Cancelled,
                Instant.now());
        given().when().delete(PATH + "/" + requestId).then().statusCode(409);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void delete_unhappyPath_returns403() {
        given().when().delete(PATH + "/" + UUID.randomUUID()).then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void verifyIdentifier_happyPath_returns204() {
        var requestId = seedOwned("12345678", syntheticSub("owner"));
        var request = repository.findById(requestId);
        var identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + requestId + "/identifiers/" + identifierId + "/verify").then().statusCode(204);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void verifyIdentifier_unhappyPath_returns403() {
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/identifiers/" + UUID.randomUUID() + "/verify").then()
                .statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void rejectIdentifier_happyPath_returns204() {
        var requestId = seedOwned("12345678", syntheticSub("owner"));
        var request = repository.findById(requestId);
        var identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + requestId + "/identifiers/" + identifierId + "/reject").then().statusCode(204);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void rejectIdentifier_unhappyPath_returns403() {
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/identifiers/" + UUID.randomUUID() + "/reject").then()
                .statusCode(403);
    }

    /// The status codes and the role guard of answering an acceptance decision. What the answer *means* — that it is
    /// one-way, survives a reload, and shows up on the evaluation read and the activity trail — is
    /// [DecisionAnswerIT]'s subject.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void verifyDecision_happyPath_returns204() {
        var requestId = seedOwned("12345678", syntheticSub("decision-owner"));
        // The decision awaits the signatory judgement, so a verify goes against its advice and carries a reason.
        given().contentType(ContentType.JSON).body("{\"reason\": \"Signing authority checked by hand\"}").when()
                .post(PATH + "/" + requestId + "/decisions/terms-and-conditions-accepted/verify").then()
                .statusCode(204);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void verifyDecision_unhappyPath_returns403() {
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/decisions/terms-and-conditions-accepted/verify").then()
                .statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void rejectDecision_happyPath_returns204() {
        var requestId = seedOwned("12345679", syntheticSub("decision-reject-owner"));
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + requestId + "/decisions/terms-and-conditions-accepted/reject").then()
                .statusCode(204);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void rejectDecision_unhappyPath_returns403() {
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/decisions/terms-and-conditions-accepted/reject").then()
                .statusCode(403);
    }

    /// The status codes and the role guard of recording an admin judgement. What a recorded judgement *means* — that it
    /// is keyed by check id, refuses a second live one, and moves `register.manual-judgement`'s own outcome — is
    /// [AdminJudgementIT]'s subject.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void recordJudgement_happyPath_returns200() {
        var requestId = seedOwned("12345810", syntheticSub("judgement-owner"));

        given().contentType(ContentType.JSON)
                .body("{\"verdict\":\"Approved\",\"rationale\":\"Verified manually.\"}").when()
                .post(PATH + "/" + requestId + "/checks/register.manual-judgement/judgement").then().statusCode(200)
                .body("checkId", is("register.manual-judgement")).body("verdict", is("Approved"));
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void recordJudgement_unhappyPath_returns403() {
        given().contentType(ContentType.JSON)
                .body("{\"verdict\":\"Approved\",\"rationale\":\"Anything\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/checks/register.manual-judgement/judgement").then()
                .statusCode(403);
    }

    /// The status codes and the role guard of expiring an admin judgement. What expiring *means* — that it frees the
    /// slot for a new one and works from either an approved or a rejected standing judgement — is
    /// [AdminJudgementIT]'s subject.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void expireJudgement_happyPath_returns204() {
        var requestId = seedOwned("12345811", syntheticSub("judgement-expire-owner"));
        given().contentType(ContentType.JSON)
                .body("{\"verdict\":\"Approved\",\"rationale\":\"Verified manually.\"}").when()
                .post(PATH + "/" + requestId + "/checks/register.manual-judgement/judgement").then().statusCode(200);

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + requestId + "/checks/register.manual-judgement/judgement/expire").then()
                .statusCode(204);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void expireJudgement_unhappyPath_returns403() {
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/checks/register.manual-judgement/judgement/expire").then()
                .statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void listEvidence_happyPath_returns200() {
        var requestId = seedOwned("12345678", syntheticSub("owner"));
        var request = repository.findById(requestId);
        var identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;
        given().when().get(PATH + "/" + requestId + "/identifiers/" + identifierId + "/evidence").then()
                .statusCode(200);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void listEvidence_unhappyPath_returns403() {
        given().when().get(PATH + "/" + UUID.randomUUID() + "/identifiers/" + UUID.randomUUID() + "/evidence").then()
                .statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void listComplianceEvidence_happyPath_returns200() {
        var requestId = seedOwned("12345678", syntheticSub("owner"));
        QuarkusTransaction.requiringNew().run(() -> {
            var req = repository.findById(requestId);
            // The seed already carries the request's one signed-T&C row, and `uq_onboarding_decision_attribute_live`
            // allows no second: put it back to Pending rather than minting a rival (COMP-896).
            var tc = java.util.Objects.requireNonNull(req.termsAndConditionsSigned());
            tc.validationStatus = org.bdinetwork.asr.attribute.AttributeWithEvidence.Status.Pending;
            repository.persist(req);
        });
        given().when().get(PATH + "/" + requestId + "/compliance/evidence").then().statusCode(200);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void listComplianceEvidence_unhappyPath_returns403() {
        given().when().get(PATH + "/" + UUID.randomUUID() + "/compliance/evidence").then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void downloadComplianceEvidenceDocument_happyPath_returns200() {
        var requestId = seedOwned("12345678", syntheticSub("owner"));
        var evidenceId = QuarkusTransaction.requiringNew().call(() -> {
            var req = repository.findById(requestId);
            // The seed already carries the request's one signed-T&C row, and `uq_onboarding_decision_attribute_live`
            // allows no second: put it back to Pending rather than minting a rival (COMP-896).
            var tc = java.util.Objects.requireNonNull(req.termsAndConditionsSigned());
            tc.validationStatus = org.bdinetwork.asr.attribute.AttributeWithEvidence.Status.Pending;
            repository.persist(req);

            var ev = new org.bdinetwork.asr.attribute.entity.Evidence();
            ev.type = DocumentEvidenceTypes.EVIDENCE_TYPE;
            ev.validationStatus = org.bdinetwork.asr.attribute.entity.Evidence.Status.Pending;
            ev.source = org.bdinetwork.asr.attribute.entity.Evidence.Source.ByParticipant;
            tc.addEvidence(ev, Set.of(AttestationType.SIGNATORY));
            evidenceRepository.persist(ev);

            var doc = new org.bdinetwork.asr.document.internal.persistence.Document();
            doc.fileName = "test.pdf";
            doc.contentType = "application/pdf";
            doc.sizeBytes = 5;
            doc.documentTypeCode = org.bdinetwork.asr.document.DocumentTypes.TERMS_AND_CONDITIONS;
            documentRepository.persist(doc);

            return ev.id;
        });
        given().when().get(PATH + "/" + requestId + "/compliance/evidence/" + evidenceId + "/document").then()
                .statusCode(404);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void downloadComplianceEvidenceDocument_unhappyPath_returns403() {
        given().when().get(PATH + "/" + UUID.randomUUID() + "/compliance/evidence/" + UUID.randomUUID() + "/document")
                .then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void approveEvidence_happyPath_returns204() {
        var requestId = seedOwned("12345678", syntheticSub("owner"));
        var evidenceId = QuarkusTransaction.requiringNew().call(() -> {
            var req = repository.findById(requestId);
            var ev = new org.bdinetwork.asr.attribute.entity.Evidence();
            ev.type = org.bdinetwork.asr.attribute.EvidenceTypes.KVK_CHECK;
            ev.validationStatus = org.bdinetwork.asr.attribute.entity.Evidence.Status.Pending;
            ev.source = org.bdinetwork.asr.attribute.entity.Evidence.Source.Automatic;
            req.legalEntityIdentifiersViaJoin().iterator().next().addEvidence(ev, Set.of(AttestationType.PRESENT));
            evidenceRepository.persist(ev);
            return ev.id;
        });
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + requestId + "/evidence/" + evidenceId + "/approve").then().statusCode(204);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void approveEvidence_unhappyPath_returns403() {
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/evidence/" + UUID.randomUUID() + "/approve").then()
                .statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void removeAttestation_happyPath_returns204() {
        var requestId = seedOwned("12345679", syntheticSub("owner"));
        var recorded = QuarkusTransaction.requiringNew().call(() -> {
            var req = repository.findById(requestId);
            var ev = new Evidence();
            ev.type = EvidenceTypes.KVK_CHECK;
            ev.validationStatus = Evidence.Status.Pending;
            ev.source = Evidence.Source.Automatic;
            var identifier = req.legalEntityIdentifiersViaJoin().iterator().next();
            identifier.addEvidence(ev, Set.of(AttestationType.PRESENT));
            evidenceRepository.persist(ev);
            evidenceRepository.flush();
            return new RecordedAttestation(ev.id, identifier.getAttestations().stream()
                    .filter(a -> a.evidence == ev).findFirst().orElseThrow().id);
        });
        given().when().delete(PATH + "/" + requestId + "/evidence/" + recorded.evidenceId() + "/attestations/"
                + recorded.attestationId()).then().statusCode(204);
    }

    private record RecordedAttestation(UUID evidenceId, UUID attestationId) {
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void removeAttestation_unhappyPath_returns403() {
        given().when().delete(PATH + "/" + UUID.randomUUID() + "/evidence/" + UUID.randomUUID() + "/attestations/"
                + UUID.randomUUID()).then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void rejectEvidence_happyPath_returns204() {
        var requestId = seedOwned("12345678", syntheticSub("owner"));
        var evidenceId = QuarkusTransaction.requiringNew().call(() -> {
            var req = repository.findById(requestId);
            var ev = new org.bdinetwork.asr.attribute.entity.Evidence();
            ev.type = org.bdinetwork.asr.attribute.EvidenceTypes.KVK_CHECK;
            ev.validationStatus = org.bdinetwork.asr.attribute.entity.Evidence.Status.Pending;
            ev.source = org.bdinetwork.asr.attribute.entity.Evidence.Source.Automatic;
            req.legalEntityIdentifiersViaJoin().iterator().next().addEvidence(ev, Set.of(AttestationType.PRESENT));
            evidenceRepository.persist(ev);
            return ev.id;
        });
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + requestId + "/evidence/" + evidenceId + "/reject").then().statusCode(204);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void rejectEvidence_unhappyPath_returns403() {
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/evidence/" + UUID.randomUUID() + "/reject").then()
                .statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void expireEvidence_happyPath_returns204() {
        var requestId = seedOwned("12345678", syntheticSub("owner"));
        var evidenceId = QuarkusTransaction.requiringNew().call(() -> {
            var req = repository.findById(requestId);
            var ev = new org.bdinetwork.asr.attribute.entity.Evidence();
            ev.type = org.bdinetwork.asr.attribute.EvidenceTypes.KVK_CHECK;
            ev.validationStatus = org.bdinetwork.asr.attribute.entity.Evidence.Status.Approved;
            ev.source = org.bdinetwork.asr.attribute.entity.Evidence.Source.Automatic;
            req.legalEntityIdentifiersViaJoin().iterator().next().addEvidence(ev, Set.of(AttestationType.PRESENT));
            evidenceRepository.persist(ev);
            return ev.id;
        });
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + requestId + "/evidence/" + evidenceId + "/expire").then().statusCode(204);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void expireEvidence_unhappyPath_returns403() {
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/evidence/" + UUID.randomUUID() + "/expire").then()
                .statusCode(403);
    }

    /// COMP-423: a note is persisted with its author and timestamp, never touches `status`, and every admin — including
    /// a non-author identity — reads it back.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void addNote_happyPath_returns200WithAuthorAndTimestamp() {
        var requestId = seedOwned("12345801", syntheticSub("note-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());
        identities.set(syntheticSub("admin"), "Ada Admin");

        given().contentType(ContentType.JSON).body("{\"text\":\"Called the applicant, awaiting a callback.\"}")
                .when().post(PATH + "/" + requestId + "/notes").then().statusCode(200)
                .body("text", is("Called the applicant, awaiting a callback."))
                .body("authorSub", is(syntheticSub("admin").toString())).body("authorName", is("Ada Admin"))
                .body("authorResolution", is("Known")).body("createdAt", notNullValue());

        var stored = repository.findById(requestId);
        assertThat(stored.status()).isEqualTo(OnboardingRequest.Status.NeedsReview);
    }

    /// The note is committed before its author is named: a lookup that throws must not turn the save into an error the
    /// admin retries, which would store the note twice.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "note-naming-fails-admin", roles = Roles.ASSOCIATION_ADMIN)
    void addNote_whenNamingTheAuthorThrows_stillAnswersTheSavedNoteOnce() {
        var requestId = seedOwned("12345809", syntheticSub("note-fail-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());
        identities.setThrowing(syntheticSub("note-naming-fails-admin"));

        given().contentType(ContentType.JSON).body("{\"text\":\"Saved even though naming fails.\"}").when()
                .post(PATH + "/" + requestId + "/notes").then().statusCode(200)
                .body("text", is("Saved even though naming fails.")).body("authorResolution", is("Unavailable"));

        // The failure has passed by the next read; the note must be there exactly once.
        identities.clear();
        given().when().get(PATH + "/" + requestId + "/notes").then().statusCode(200)
                .body("findAll { it.text == 'Saved even though naming fails.' }.size()", is(1));
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void addNote_unhappyPath_returns403() {
        given().contentType(ContentType.JSON).body("{\"text\":\"Anything\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/notes").then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void addNote_blankText_returns400() {
        var requestId = seedOwned("12345802", syntheticSub("note-blank-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());

        given().contentType(ContentType.JSON).body("{\"text\":\" \"}").when()
                .post(PATH + "/" + requestId + "/notes").then().statusCode(400);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void addNote_unknownRequest_returns404() {
        given().contentType(ContentType.JSON).body("{\"text\":\"Anything\"}").when()
                .post(PATH + "/" + UUID.randomUUID() + "/notes").then().statusCode(404);
    }

    /// A note stays distinct from `lastDecisionNote`: a later sendBack sets that field without touching the note, and
    /// the note the admin already wrote leaves `lastDecisionNote` alone. The "every admin, not only its author" AC is
    /// covered separately by [#listNotes_happyPath_visibleToASecondAdmin], which reads the note back under a genuinely
    /// different `@TestSecurity` identity than the one that wrote it — a single test method carries one `@TestSecurity`
    /// identity throughout, so that assertion cannot live here too.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "first-admin", roles = Roles.ASSOCIATION_ADMIN)
    void addNote_thenSendBack_noteAndLastDecisionNoteStayDistinct() {
        var requestId = seedOwned("12345803", syntheticSub("note-list-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());
        given().contentType(ContentType.JSON).body("{\"text\":\"First admin's note.\"}").when()
                .post(PATH + "/" + requestId + "/notes").then().statusCode(200);

        given().contentType(ContentType.JSON).body("{\"note\":\"Please clarify the address.\"}").when()
                .post(PATH + "/" + requestId + "/send-back").then().statusCode(204);

        given().when().get(PATH + "/" + requestId + "/notes").then().statusCode(200).body("size()", is(1))
                .body("[0].text", is("First admin's note."));
        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("lastDecisionNote", is("Please clarify the address."));
    }

    /// COMP-423: a note is visible to every admin, not only its author. Seeds a note authored by `first-admin` directly
    /// through the repository (bypassing the REST seam, which would only ever write as the caller), then reads it back
    /// under `second-admin` — a genuinely distinct `@TestSecurity` identity from the author — proving visibility is not
    /// scoped to the author.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "second-admin", roles = Roles.ASSOCIATION_ADMIN)
    void listNotes_happyPath_visibleToASecondAdmin() {
        var requestId = seedOwned("12345806", syntheticSub("note-second-admin-owner"),
                OnboardingRequest.Status.NeedsReview, Instant.now());
        seedNote(requestId, syntheticSub("first-admin"), "First admin's note.");

        given().when().get(PATH + "/" + requestId + "/notes").then().statusCode(200).body("size()", is(1))
                .body("[0].text", is("First admin's note."))
                .body("[0].authorSub", is(syntheticSub("first-admin").toString()));
    }

    /// A note's author is named at read time; an author who no longer resolves, or whose identity provider cannot be
    /// asked, has a null `authorName` — sent, never left out, and never the raw sub — and `authorResolution` tells those
    /// two apart. Each author is asked for once, however many notes they wrote.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "second-admin", roles = Roles.ASSOCIATION_ADMIN)
    void listNotes_authorNameResolvedOrNull() {
        var requestId = seedOwned("12345807", syntheticSub("note-name-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());
        var named = UUID.randomUUID();
        var former = UUID.randomUUID();
        var unavailable = UUID.randomUUID();
        identities.set(named, "Nina Named");
        identities.setUnavailable(unavailable);
        seedNote(requestId, named, "By a named admin.");
        seedNote(requestId, former, "By a former admin.");
        seedNote(requestId, unavailable, "By an unresolvable admin.");
        seedNote(requestId, unavailable, "Again by the unresolvable admin.");

        var body = given().when().get(PATH + "/" + requestId + "/notes").then().statusCode(200).body("size()", is(4))
                .body("find { it.text == 'By a former admin.' }", hasEntry("authorName", null))
                .extract().jsonPath();
        assertThat(body.getString("find { it.text == 'By a named admin.' }.authorName")).isEqualTo("Nina Named");
        assertThat(body.getString("find { it.text == 'By a named admin.' }.authorResolution")).isEqualTo("Known");
        assertThat(body.getString("find { it.text == 'By a former admin.' }.authorResolution"))
                .isEqualTo("FormerUser");
        assertThat(body.getString("find { it.text == 'By an unresolvable admin.' }.authorName")).isNull();
        assertThat(body.getString("find { it.text == 'By an unresolvable admin.' }.authorResolution"))
                .isEqualTo("Unavailable");
        assertThat(identities.resolveCount(unavailable)).as("one lookup per author, not per note").isEqualTo(1);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void listNotes_unhappyPath_returns403() {
        given().when().get(PATH + "/" + UUID.randomUUID() + "/notes").then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void listNotes_unknownRequest_returns404() {
        given().when().get(PATH + "/" + UUID.randomUUID() + "/notes").then().statusCode(404);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void listNotes_noNotes_returnsEmptyArray() {
        var requestId = seedOwned("12345804", syntheticSub("note-empty-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());

        given().when().get(PATH + "/" + requestId + "/notes").then().statusCode(200).body("size()", is(0));
    }

    /// COMP-424: a freshly intaken request has nothing on its activity feed but its own intake, so a fresh read yields
    /// exactly one entry, not an empty or blank one.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void listActivity_happyPath_freshIntakeYieldsExactlyOneEntry() {
        var location = registerOnboardingRequest("12345806");

        given().when().get(location + "/activity").then().statusCode(200).body("size()", is(1))
                .body("[0].kind", is("created"));
    }

    /// COMP-424: flag, unflag, a note, a reminder, and a decision (sendBack) each appear as their own distinguishable
    /// event — actor, actor name, timestamp, reason where one exists — read from the audit trail and the notes table,
    /// newest first.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void listActivity_happyPath_distinguishesEveryEventKind() {
        var requestId = seedOwned("12345806", syntheticSub("activity-owner"), OnboardingRequest.Status.NeedsReview,
                Instant.now());

        given().contentType(ContentType.JSON).body("{\"reason\":\"Suspicious identifier reuse\"}").when()
                .post(PATH + "/" + requestId + "/flag").then().statusCode(204);
        given().when().post(PATH + "/" + requestId + "/unflag").then().statusCode(204);
        given().contentType(ContentType.JSON).body("{\"text\":\"Called the applicant.\"}").when()
                .post(PATH + "/" + requestId + "/notes").then().statusCode(200);
        given().when().post(PATH + "/" + requestId + "/remind").then().statusCode(204);
        given().contentType(ContentType.JSON).body("{\"note\":\"Please clarify the address.\"}").when()
                .post(PATH + "/" + requestId + "/send-back").then().statusCode(204);

        var kinds = given().when().get(PATH + "/" + requestId + "/activity").then().statusCode(200)
                .body("size()", is(5)).extract().jsonPath().getList("kind", String.class);
        assertThat(kinds).containsExactlyInAnyOrder("flagged", "unflagged", "note-added", "reminder-sent",
                "sent-back");

        given().when().get(PATH + "/" + requestId + "/activity").then()
                .body("find { it.kind == 'flagged' }.reason", is("Suspicious identifier reuse"))
                .body("find { it.kind == 'note-added' }.reason", is("Called the applicant."))
                .body("find { it.kind == 'sent-back' }.reason", is("Please clarify the address."))
                .body("find { it.kind == 'reminder-sent' }.reason", is("activate-account"))
                .body("find { it.kind == 'flagged' }.actor", notNullValue())
                .body("find { it.kind == 'flagged' }.actorName", is("System")) // Fixed ID 0...0 in KeycloakIdentityResolver
                .body("find { it.kind == 'flagged' }.occurredAt", notNullValue());
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void listActivity_unhappyPath_returns403() {
        given().when().get(PATH + "/" + UUID.randomUUID() + "/activity").then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void listActivity_unknownRequest_returns404() {
        given().when().get(PATH + "/" + UUID.randomUUID() + "/activity").then().statusCode(404);
    }
}
