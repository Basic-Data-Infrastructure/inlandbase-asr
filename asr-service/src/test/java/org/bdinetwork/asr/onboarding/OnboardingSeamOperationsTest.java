package org.bdinetwork.asr.onboarding;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Stream;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationTypeResolver;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.entity.RegisterExtract;
import org.bdinetwork.asr.attribute.internal.persistence.EvidenceRepository;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.attribute.internal.persistence.RegisterExtractRepository;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.marketplace.asr.eherkenning.EHerkenningEvidenceTypes;
import org.bdinetwork.marketplace.asr.eherkenning.internal.persistence.EHerkenningEvidence;
import org.bdinetwork.marketplace.asr.eherkenning.internal.persistence.EHerkenningEvidenceRepository;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// HTTP-level characterization of the onboarding + evidence seam operations (ADR-00022, PRD #159): pins the externally
/// observable behavior — status codes, response payloads, and persisted state — of the onboarding lifecycle verbs, the
/// evidence lifecycle verbs, and the control-evidence summary embedded in the back-office read, BEFORE the module-seam
/// restructuring moves any production code. Later slices may relocate this class (package/imports shift), but every
/// assertion here must stay unchanged and green.
///
/// Sibling coverage (already HTTP-level on main): intake create/duplicate-warning/participant-exists-409 in
/// [nl.ctn.asr.onboarding.CtnNlOnboardingProviderTest], enrichment + not-editable-409 in
/// [OnboardingEnrichmentResourceTest], document-evidence upload/list in [EvidenceIT] / [EvidenceEndToEndIT], eHerkenning
/// attestation recording in [EHerkenningTokenStepUpTest].
@QuarkusTest
@Tag("requires-database")
class OnboardingSeamOperationsTest {

    private static final String PATH = "/v1/onboarding-requests";
    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");
    private static final String INTAKE_COUNTRY = "NL";

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifiers;

    @Inject
    EvidenceRepository evidences;

    @Inject
    RegisterExtractRepository registerExtracts;

    @Inject
    EHerkenningEvidenceRepository ehEvidences;

    @Inject
    AttestationTypeResolver attestationTypes;

    /// The synthetic actor sub the resource derives from a non-UUID principal, so a seeded request can be owned by a
    /// `@TestSecurity` user.
    private static UUID syntheticSub(String principalName) {
        return UUID.nameUUIDFromBytes(principalName.getBytes(StandardCharsets.UTF_8));
    }

    // ---------------------------------------------------------------
    // Onboarding request lifecycle transitions over HTTP (ADR-00012)
    // ---------------------------------------------------------------

    /// COMP-410 retired the separate admin claim step outright: submit already lands the request in NeedsReview, so
    /// approve is directly available with no prior start-review call.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void approve_asAdmin_needsReviewRequest_returns200_andRequestReadsApproved() {
        var requestId = seed("83245678", Status.NeedsReview, UUID.randomUUID(), "Kade 5");

        // Approve is the one decision answering a body: the admission summary (COMP-379).
        given().contentType(ContentType.JSON).body(OnboardingFixtures.APPROVE_WITH_REASON).when()
                .post(PATH + "/" + requestId + "/approve").then().statusCode(200)
                .body("participantId", org.hamcrest.Matchers.notNullValue());

        given().when().get(PATH + "/" + requestId).then().statusCode(200).body("status", is("Approved"));
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void reject_asAdmin_needsReviewRequestWithNote_returns204_andRequestReadsDeclinedWithNote() {
        var requestId = seed("83345678", Status.NeedsReview, UUID.randomUUID(), "Kade 5");

        given().contentType(ContentType.JSON).body(Map.of("note", "KvK extract missing")).when()
                .post(PATH + "/" + requestId + "/reject").then().statusCode(204);

        given().when().get(PATH + "/" + requestId).then().statusCode(200).body("status", is("Declined"))
                .body("lastDecisionNote", is("KvK extract missing"));
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void sendBack_asAdmin_needsReviewRequestWithNote_returns204_andRequestReadsSentBack() {
        var requestId = seed("83445678", Status.NeedsReview, UUID.randomUUID(), "Kade 5");

        given().contentType(ContentType.JSON).body(Map.of("note", "Please add the registered office address")).when()
                .post(PATH + "/" + requestId + "/send-back").then().statusCode(204);

        given().when().get(PATH + "/" + requestId).then().statusCode(200).body("status", is("SentBack"))
                .body("lastDecisionNote", is("Please add the registered office address"));
    }

    /// Illegal lifecycle edge over HTTP: `approve` demands NeedsReview, so a Created request answers 409 with an RFC
    /// 9457 problem detail and the request does not move.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void approve_asAdmin_createdRequest_illegalTransition_returns409_andRequestUnmoved() {
        var requestId = seed("83545678", Status.Created, UUID.randomUUID(), "Kade 5");

        given().contentType(ContentType.JSON).when().post(PATH + "/" + requestId + "/approve").then().statusCode(409)
                .body("status", is(409));

        given().when().get(PATH + "/" + requestId).then().statusCode(200).body("status", is("Created"));
    }

    @Test
    @TestSecurity(user = "resubmit-owner", roles = Roles.REQUESTOR)
    void resubmit_asOwner_sentBackRequest_returns204_andRequestReadsNeedsReview() {
        var requestId = seed("83645678", Status.SentBack, syntheticSub("resubmit-owner"), "Kade 5");

        given().when().post(PATH + "/" + requestId + "/resubmit").then().statusCode(204);

        given().when().get(PATH + "/" + requestId).then().statusCode(200).body("status", is("NeedsReview"));
    }

    /// The applicant's ChangesRequested correction round-trip: the owner edits the organisation name through the NL
    /// edit route and then resubmits. Editing and resubmitting are each covered on their own, but only together do they
    /// prove the correction survives the transition rather than being overwritten by it.
    @Test
    @TestSecurity(user = "resubmit-editor", roles = Roles.REQUESTOR)
    void editThenResubmit_asOwner_sentBackRequest_readsNeedsReviewCarryingTheCorrection() {
        var requestId = seed("83845678", Status.SentBack, syntheticSub("resubmit-editor"), "Kade 5");

        // The whole editable form goes back, as the wizard sends it: edit copies every scalar it carries, so omitting
        // the address here would blank it and the resubmit would legitimately fail the address.line1-present guard.
        given().contentType(ContentType.JSON)
                .body(Map.of("legalName", "Eindhoven Logistics Holding B.V.", "applicantName", "Sanne Seam", "street",
                        "Kade", "houseNumber", "5", "postalCode", "1011AB", "city", "Amsterdam", "countryCode", "NL"))
                .when().put("/v1/onboarding/ctn-nl/" + requestId).then().statusCode(204);

        given().when().post(PATH + "/" + requestId + "/resubmit").then().statusCode(204);

        var stored = QuarkusTransaction.requiringNew().call(() -> repository.findById(requestId));
        assertThat(stored.status()).isEqualTo(Status.NeedsReview);
        assertThat(stored.legalName).isEqualTo("Eindhoven Logistics Holding B.V.");
    }

    /// The ADR-00012 Phase 4 enrichment guard over HTTP: an NL request without the systematic address line may not be
    /// resubmitted — 409 problem detail, request stays ChangesRequested.
    @Test
    @TestSecurity(user = "resubmit-incomplete", roles = Roles.REQUESTOR)
    void resubmit_asOwner_enrichmentIncomplete_returns409_andRequestStaysChangesRequested() {
        var requestId = seed("83745678", Status.SentBack, syntheticSub("resubmit-incomplete"), null);

        given().when().post(PATH + "/" + requestId + "/resubmit").then().statusCode(409).body("status", is(409));

        var stored = QuarkusTransaction.requiringNew().call(() -> repository.findById(requestId));
        assertThat(stored.status()).isEqualTo(Status.SentBack);
    }

    // ---------------------------------------------------------------
    // Evidence lifecycle transitions over HTTP (evidence sub-routes)
    // ---------------------------------------------------------------

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void approveEvidence_asAdmin_pendingEvidence_returns204_andEvidencePersistedApproved() {
        var requestId = seed("84145678", Status.NeedsReview, UUID.randomUUID(), "Kade 5");
        var evidenceId = attachEvidence("84145678", EvidenceTypes.KVK_CHECK, Evidence.Status.Pending);

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + requestId + "/evidence/" + evidenceId + "/approve").then().statusCode(204);

        assertThat(storedStatus(evidenceId)).isEqualTo(Evidence.Status.Approved);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void rejectEvidence_asAdmin_pendingEvidence_returns204_andEvidencePersistedRejected() {
        var requestId = seed("84245678", Status.NeedsReview, UUID.randomUUID(), "Kade 5");
        var evidenceId = attachEvidence("84245678", EvidenceTypes.KVK_CHECK, Evidence.Status.Pending);

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + requestId + "/evidence/" + evidenceId + "/reject").then().statusCode(204);

        assertThat(storedStatus(evidenceId)).isEqualTo(Evidence.Status.Rejected);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void expireEvidence_asAdmin_approvedEvidence_returns204_andEvidencePersistedExpired() {
        var requestId = seed("84345678", Status.NeedsReview, UUID.randomUUID(), "Kade 5");
        var evidenceId = attachEvidence("84345678", EvidenceTypes.KVK_CHECK, Evidence.Status.Approved);

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + requestId + "/evidence/" + evidenceId + "/expire").then().statusCode(204);

        assertThat(storedStatus(evidenceId)).isEqualTo(Evidence.Status.Expired);
    }

    /// Illegal evidence edge over HTTP: `reject` is only legal from Pending, so already-Approved evidence answers 409
    /// and keeps its status.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void rejectEvidence_asAdmin_approvedEvidence_illegalTransition_returns409_andEvidenceUnmoved() {
        var requestId = seed("84445678", Status.NeedsReview, UUID.randomUUID(), "Kade 5");
        var evidenceId = attachEvidence("84445678", EvidenceTypes.KVK_CHECK, Evidence.Status.Approved);

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + requestId + "/evidence/" + evidenceId + "/reject").then().statusCode(409)
                .body("status", is(409));

        assertThat(storedStatus(evidenceId)).isEqualTo(Evidence.Status.Approved);
    }

    /// A closed request is read-only for evidence verdicts: each of the three verbs answers 409 not-editable on every
    /// terminal status and leaves the evidence where it was. One case per (verb, status) so a red names its own pair.
    @ParameterizedTest(name = "{0} on a {2} request")
    @MethodSource("closedRequestVerdicts")
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void evidenceVerdicts_asAdmin_onClosedRequest_return409NotEditable_andEvidenceUnmoved(
            String verb,
            Evidence.Status evidenceStatus,
            Status closed,
            String kvk) {
        var requestId = seed(kvk, closed, UUID.randomUUID(), "Kade 5");
        var evidenceId = attachEvidence(kvk, EvidenceTypes.KVK_CHECK, evidenceStatus);

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + requestId + "/evidence/" + evidenceId + "/" + verb).then().statusCode(409)
                .body("type", org.hamcrest.Matchers.endsWith("not-editable"));

        assertThat(storedStatus(evidenceId)).isEqualTo(evidenceStatus);
    }

    /// Every verb against every terminal status, each with a distinct KvK number.
    static Stream<Arguments> closedRequestVerdicts() {
        var verbs = new String[] { "approve", "reject", "expire" };
        var evidence = new Evidence.Status[] { Evidence.Status.Pending, Evidence.Status.Pending,
                Evidence.Status.Approved };
        var closed = new Status[] { Status.Approved, Status.Declined, Status.Cancelled, Status.Archived };
        var cases = Stream.<Arguments>builder();
        for (var v = 0; v < verbs.length; v++) {
            for (var i = 0; i < closed.length; i++) {
                cases.add(Arguments.of(verbs[v], evidence[v], closed[i], "86" + (v + 1) + i + "5678"));
            }
        }
        return cases.build();
    }

    /// Evidence is addressed within its request: an evidence id paired with a foreign request id is 404, not acted on.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void approveEvidence_asAdmin_evidenceNotInThatRequest_returns404() {
        seed("84545678", Status.NeedsReview, UUID.randomUUID(), "Kade 5");
        var otherRequestId = seed("84645678", Status.NeedsReview, UUID.randomUUID(), "Kade 5");
        var evidenceId = attachEvidence("84545678", EvidenceTypes.KVK_CHECK, Evidence.Status.Pending);

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + otherRequestId + "/evidence/" + evidenceId + "/approve").then()
                .statusCode(404);

        assertThat(storedStatus(evidenceId)).isEqualTo(Evidence.Status.Pending);
    }

    // ---------------------------------------------------------------
    // Control-evidence summary embedded in the back-office read (ADR-00014)
    // ---------------------------------------------------------------

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void byId_asAdmin_withApprovedEHerkenningAttestation_embedsControlEvidenceSummary() {
        var requestId = seed("85145678", Status.NeedsReview, UUID.randomUUID(), "Kade 5");
        var evidenceId = attachEvidence("85145678", EHerkenningEvidenceTypes.EVIDENCE_TYPE,
                Evidence.Status.Approved);
        attachEHerkenningDetails(evidenceId, "SUBSTANTIAL", "as-pseudo-sum");

        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("evidenceDetails.type", is("EHerkenning")).body("evidenceDetails.matched", is(true))
                .body("evidenceDetails.flagged", is(false)).body("evidenceDetails.assuranceLevel", is("SUBSTANTIAL"))
                .body("evidenceDetails.details.actingSubjectPseudonym", is("as-pseudo-sum"));
    }

    /// A rejected attestation surfaces as flagged (fraud/mistake guard), not matched.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void byId_asAdmin_withRejectedEHerkenningAttestation_summaryIsFlaggedNotMatched() {
        var requestId = seed("85245678", Status.NeedsReview, UUID.randomUUID(), "Kade 5");
        var evidenceId = attachEvidence("85245678", EHerkenningEvidenceTypes.EVIDENCE_TYPE,
                Evidence.Status.Rejected);
        attachEHerkenningDetails(evidenceId, "SUBSTANTIAL", "as-pseudo-flag");

        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("evidenceDetails.matched", is(false)).body("evidenceDetails.flagged", is(true));
    }

    /// No step-up yet: `evidenceDetails` is omitted entirely, and non-control evidence (a document upload) does not
    /// fill it.
    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void byId_asAdmin_withOnlyNonControlEvidence_summaryStaysAbsent() {
        var requestId = seed("85345678", Status.NeedsReview, UUID.randomUUID(), "Kade 5");
        attachEvidence("85345678", EvidenceTypes.KVK_CHECK, Evidence.Status.Pending);

        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("evidenceDetails", nullValue());
    }

    // ---------------------------------------------------------------
    // Seeding helpers (setup only — assertions above stay at the HTTP
    // seam or on persisted state)
    // ---------------------------------------------------------------

    private UUID seed(String kvkNumber, Status target, UUID applicantUserId, @Nullable String street) {
        var request = new OnboardingRequest();
        request.legalName = "Seam Probe B.V.";
        request.applicantName = "Sanne Seam";
        request.applicantEmail = "sanne@probe.example";
        request.applicantUserId = applicantUserId;
        request.intakeCountry = INTAKE_COUNTRY;
        request.street = street;
        request.houseNumber = street == null ? null : "5";
        request.postalCode = street == null ? null : "1011AB";
        request.city = street == null ? null : "Amsterdam";
        request.submittedAt = Instant.now();
        OnboardingFixtures.acceptTerms(request);

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(SCHEME_0106, kvkNumber);
        // Verified so the NL evaluator's identifier.verified (acceptObs=BLOCKS) is satisfied and approve can proceed;
        // evidence-specific tests below override this via attachEvidence.
        identifier.validationStatus = AttributeWithEvidence.Status.Verified;
        request.addIdentifier(identifier);
        OnboardingFixtures.recordMandate(request);

        OnboardingLifecycleSeed.driveTo(request, target);
        QuarkusTransaction.requiringNew().run(() -> {
            request.legalEntityIdentifiersViaJoin().forEach(identifiers::persist);
            repository.persist(request);
            var evidence = new Evidence();
            evidence.type = EvidenceTypes.REGISTER_EXTRACT;
            evidence.source = Evidence.Source.Automatic;
            evidence.validationStatus = Evidence.Status.Approved;
            identifier.addEvidence(evidence,
                    attestationTypes.attestationTypes(evidence.type, INTAKE_COUNTRY, identifier));
            evidences.persist(evidence);

            var extract = new RegisterExtract();
            extract.evidence = evidence;
            extract.entryFound = true;
            extract.officialName = request.legalName;
            extract.address = request.street != null ? request.street + " 5" : null;
            registerExtracts.persist(extract);
        });
        return request.id;
    }

    /// Persists one evidence row for the identifier `kvkNumber` in its own transaction, so `createdAt` strictly
    /// increases across calls and "latest" stays deterministic. The Attestation Types are the ones the catalogues
    /// declare for `type` on that identifier, so the row matches what a production writer would record.
    private UUID attachEvidence(String kvkNumber, String type, Evidence.Status status) {
        var evidence = new Evidence();
        evidence.type = type;
        evidence.source = Evidence.Source.Automatic;
        evidence.validationStatus = status;
        QuarkusTransaction.requiringNew().run(() -> {
            var identifier = identifiers.findByIdentifierUri(new IdentifierUri(SCHEME_0106, kvkNumber)).get(0);
            identifier.addEvidence(evidence, attestationTypes.attestationTypes(type, INTAKE_COUNTRY, identifier));
            evidences.persist(evidence);
        });
        return evidence.id;
    }

    private void attachEHerkenningDetails(UUID evidenceId, String assuranceLevel, String pseudonym) {
        QuarkusTransaction.requiringNew().run(() -> {
            var satellite = new EHerkenningEvidence();
            satellite.evidence = evidences.findById(evidenceId);
            satellite.assuranceLevel = assuranceLevel;
            satellite.actingSubjectPseudonym = pseudonym;
            ehEvidences.persist(satellite);
        });
    }

    private Evidence.Status storedStatus(UUID evidenceId) {
        return QuarkusTransaction.requiringNew().call(() -> evidences.findById(evidenceId).validationStatus);
    }
}
