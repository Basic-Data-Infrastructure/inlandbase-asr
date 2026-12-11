package org.bdinetwork.asr.onboarding;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.EvidenceRepository;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.audit.AuditFixtures;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.marketplace.asr.eherkenning.EHerkenningEvidenceTypes;
import org.bdinetwork.marketplace.asr.eherkenning.internal.EHerkenningClaims;
import org.bdinetwork.marketplace.asr.eherkenning.internal.EHerkenningEvidencePersister;
import org.bdinetwork.marketplace.asr.eherkenning.internal.persistence.EHerkenningEvidence;
import org.bdinetwork.marketplace.asr.eherkenning.internal.persistence.EHerkenningEvidenceRepository;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// Contract test of the eHerkenning step-up endpoints (`POST
/// /v1/onboarding-requests/{id}/eherkenning/{start,complete}`): coarse role enforcement (401/403), the in-shell
/// ownership refusal (403), the editable-state refusal (409), the refusal below LoA substantial (400, no evidence; the
/// persister's own refusal is tested apart), and the match-case success that persists exactly one control evidence
/// without moving `status` (ADR-00014).
@QuarkusTest
class OnboardingStepUpResourceTest {

    private static final String PATH = "/v1/onboarding-requests";
    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri VAT_SCHEME = new SchemeUri("urn:bdi:legal-id:vat");

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    EvidenceRepository evidences;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    EHerkenningEvidenceRepository ehEvidences;

    @Inject
    EHerkenningEvidencePersister ehPersister;

    @Inject
    LegalEntityIdentifierRepository identifiers;

    private static Map<String, Object> completePayload(String kvkNumber) {
        var body = new HashMap<String, Object>();
        body.put("kvkNumber", kvkNumber);
        body.put("loa", "loa3");
        body.put("actingSubjectPseudonym", "as-pseudo-1");
        body.put("represents", true);
        return body;
    }

    private static UUID syntheticSub(String principalName) {
        return UUID.nameUUIDFromBytes(principalName.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void start_withoutToken_returns401() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/eherkenning/start").then().statusCode(401);
    }

    @Test
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void start_asAdminOnlyCaller_returns403() {
        given().log().all().when().post(PATH + "/" + UUID.randomUUID() + "/eherkenning/start").then().log().all()
                .statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-start", roles = Roles.REQUESTOR)
    void start_owner_returnsFrontendRelativeRoute() {
        var requestId = seed("80145678", Status.InProgress, syntheticSub("owner-start"));

        given().when().post(PATH + "/" + requestId + "/eherkenning/start").then().statusCode(200).body("redirectRoute",
                org.hamcrest.Matchers.startsWith("/"));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "stranger", roles = Roles.REQUESTOR)
    void start_byNonOwner_returns403() {
        var requestId = seed("80155678", Status.InProgress, UUID.randomUUID());

        given().when().post(PATH + "/" + requestId + "/eherkenning/start").then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "stranger", roles = Roles.REQUESTOR)
    void complete_byNonOwner_returns403() {
        var requestId = seed("80245678", Status.InProgress, UUID.randomUUID());
        var before = evidences.count();

        given().contentType(ContentType.JSON).body(completePayload("80245678")).when()
                .post(PATH + "/" + requestId + "/eherkenning/complete").then().statusCode(403);

        assertThat(evidences.count()).as("a refused step-up records no evidence").isEqualTo(before);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-ur", roles = Roles.REQUESTOR)
    void complete_ownerOnUnderReviewRequest_returns409() {
        var requestId = seed("80345678", Status.NeedsReview, syntheticSub("owner-ur"));

        given().contentType(ContentType.JSON).body(completePayload("80345678")).when()
                .post(PATH + "/" + requestId + "/eherkenning/complete").then().statusCode(409);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-ok", roles = Roles.REQUESTOR)
    void complete_match_persistsOneAttestation_statusUnchanged() {
        var requestId = seed("80445678", Status.InProgress, syntheticSub("owner-ok"));
        var before = evidences.count();

        given().contentType(ContentType.JSON).body(completePayload("80445678")).when()
                .post(PATH + "/" + requestId + "/eherkenning/complete").then().statusCode(200)
                .body("matched", org.hamcrest.Matchers.is(true));

        assertThat(evidences.count()).as("exactly one evidence persisted").isEqualTo(before + 1);

        var stored = QuarkusTransaction.requiringNew().call(() -> repository.findById(requestId));
        assertThat(stored.status()).as("step-up does not move status").isEqualTo(Status.InProgress);

        var requestIdentifiers = fixtures.requiredIdentifiersOf(requestId);
        Evidence row = QuarkusTransaction.requiringNew()
                .call(() -> evidences.find(
                        EvidenceRepository.attestedByAnyIdentifier(1),
                        requestIdentifiers).firstResult());
        assertThat(row.type).isEqualTo(EHerkenningEvidenceTypes.EVIDENCE_TYPE);
        assertThat(row.source).isEqualTo(Evidence.Source.Automatic);

        var attested = QuarkusTransaction.requiringNew()
                .call(() -> repository.findById(requestId).legalEntityIdentifiersViaJoin().stream()
                        .flatMap(identifier -> identifier.getAttestations().stream())
                        .map(attestation -> attestation.evidence.type + ":" + attestation.attestationType).toList());
        assertThat(attested).as("a matched step-up attests signatory only")
                .containsExactly(EHerkenningEvidenceTypes.EVIDENCE_TYPE + ":" + AttestationType.SIGNATORY);

        EHerkenningEvidence ehRow = QuarkusTransaction.requiringNew()
                .call(() -> ehEvidences.find("evidence", row).firstResult());
        assertThat(ehRow.assuranceLevel).isEqualTo("SUBSTANTIAL");
        assertThat(ehRow.actingSubjectPseudonym).isEqualTo("as-pseudo-1");
        assertThat(ehRow.represents).isTrue();
        assertThat(ehRow.claims).contains("80445678");
        // Evidence is a reference/hash of the assertion, not the raw assertion.
        assertThat(ehRow.evidenceHash).as("evidence is a hash reference").startsWith("sha256:")
                .doesNotContain("urn:iso6523:0106:80445678");
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-loa2", roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void complete_loaBelowSubstantial_returns400_recordsNoEvidence() {
        var requestId = seed("80455678", Status.InProgress, syntheticSub("owner-loa2"));
        var before = evidences.count();
        var payload = completePayload("80455678");
        payload.put("loa", "loa2");

        given().contentType(ContentType.JSON).body(payload).when()
                .post(PATH + "/" + requestId + "/eherkenning/complete").then().statusCode(400);

        assertThat(evidences.count()).as("a refused step-up records no evidence").isEqualTo(before);
        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("evidenceDetails", org.hamcrest.Matchers.nullValue());
    }

    /// The persister refuses a round below substantial on its own, after it has recorded the evidence row: only the
    /// rollback of the surrounding transaction keeps that row out.
    @Test
    @Tag("requires-database")
    void persist_loaBelowSubstantial_throwsAndLeavesNoEvidence() {
        var requestId = seed("80465678", Status.InProgress, syntheticSub("owner-persist"));
        var before = evidences.count();

        assertThatThrownBy(() -> QuarkusTransaction.requiringNew().run(() -> {
            var identifier = repository.findById(requestId).legalEntityIdentifiersViaJoin().iterator().next();
            ehPersister.persist(identifier, new EHerkenningClaims("80465678", "loa2", "as-pseudo-1", true),
                    Evidence.Status.Approved, null, "NL");
        })).isInstanceOf(IllegalStateException.class).hasMessageContaining("below substantial");

        assertThat(evidences.count()).as("the refused round leaves no evidence").isEqualTo(before);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-byid", roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void afterMatch_adminById_exposesAttestationSummary() {
        var requestId = seed("80545678", Status.InProgress, syntheticSub("owner-byid"));

        given().contentType(ContentType.JSON).body(completePayload("80545678")).when()
                .post(PATH + "/" + requestId + "/eherkenning/complete").then().statusCode(200);

        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("evidenceDetails.matched", org.hamcrest.Matchers.is(true))
                .body("evidenceDetails.assuranceLevel", org.hamcrest.Matchers.is("SUBSTANTIAL"))
                .body("evidenceDetails.verifiedAt", org.hamcrest.Matchers.notNullValue());
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-noatt", roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void byId_withoutStepUp_attestationAbsent() {
        var requestId = seed("80645678", Status.InProgress, syntheticSub("owner-noatt"));

        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("evidenceDetails", org.hamcrest.Matchers.nullValue());
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-mis", roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void complete_mismatch_persistsFlaggedFailure_statusUnchanged() {
        var requestId = seed("80745678", Status.InProgress, syntheticSub("owner-mis"));
        var before = evidences.count();

        // Prove a different KvK than the request's identifier.
        given().contentType(ContentType.JSON).body(completePayload("99999999")).when()
                .post(PATH + "/" + requestId + "/eherkenning/complete").then().statusCode(200)
                .body("matched", org.hamcrest.Matchers.is(false)).body("flagged", org.hamcrest.Matchers.is(true));

        assertThat(evidences.count()).as("mismatch is recorded, not discarded").isEqualTo(before + 1);

        var stored = QuarkusTransaction.requiringNew().call(() -> repository.findById(requestId));
        assertThat(stored.status()).as("mismatch does not move status").isEqualTo(Status.InProgress);

        var requestIdentifiers = fixtures.requiredIdentifiersOf(requestId);
        Evidence row = QuarkusTransaction.requiringNew()
                .call(() -> evidences.find(
                        EvidenceRepository.attestedByAnyIdentifier(1),
                        requestIdentifiers).firstResult());
        assertThat(row.type).isEqualTo(EHerkenningEvidenceTypes.EVIDENCE_TYPE);
        assertThat(row.source).isEqualTo(Evidence.Source.Automatic);
        assertThat(row.validationStatus).as("flagged for admin attention").isEqualTo(Evidence.Status.Rejected);
    }

    /// A request with no KvK number records the rejection on its first identifier, whatever that identifier's scheme.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-mis-vat", roles = Roles.REQUESTOR)
    void complete_mismatchOnARequestWithoutAKvkNumber_recordsTheRejectionOnItsFirstIdentifier() {
        var requestId = seed(VAT_SCHEME, "NL001234567B01", Status.InProgress, syntheticSub("owner-mis-vat"));

        given().contentType(ContentType.JSON).body(completePayload("99999999")).when()
                .post(PATH + "/" + requestId + "/eherkenning/complete").then().statusCode(200)
                .body("matched", org.hamcrest.Matchers.is(false)).body("flagged", org.hamcrest.Matchers.is(true));

        var attested = QuarkusTransaction.requiringNew()
                .call(() -> repository.findById(requestId).legalEntityIdentifiersViaJoin().iterator().next()
                        .getAttestations().stream()
                        .map(attestation -> attestation.evidence.type + ":" + attestation.attestationType).toList());
        assertThat(attested).as("the rejected step-up is linked to the VAT identifier it was recorded on")
                .containsExactly(EHerkenningEvidenceTypes.EVIDENCE_TYPE + ":" + AttestationType.SIGNATORY);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-misbyid", roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void afterMismatch_adminByIdAndList_surfaceFlag() {
        var requestId = seed("80845678", Status.InProgress, syntheticSub("owner-misbyid"));

        given().contentType(ContentType.JSON).body(completePayload("99999999")).when()
                .post(PATH + "/" + requestId + "/eherkenning/complete").then().statusCode(200);

        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("evidenceDetails.matched", org.hamcrest.Matchers.is(false))
                .body("evidenceDetails.flagged", org.hamcrest.Matchers.is(true));

        // Admin list surfaces the flagged mismatch on this request's row.
        given().when().get(PATH).then().statusCode(200)
                .body("find { it.id == '" + requestId + "' }.evidenceDetails.flagged", org.hamcrest.Matchers.is(true));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "owner-aband", roles = Roles.REQUESTOR)
    void complete_missingKvk_returns400_persistsNothing() {
        var requestId = seed("80945678", Status.InProgress, syntheticSub("owner-aband"));
        var before = evidences.count();
        var auditBefore = AuditFixtures.countAll();

        // No usable claims: blank KvK.
        given().contentType(ContentType.JSON).body(completePayload(" ")).when()
                .post(PATH + "/" + requestId + "/eherkenning/complete").then().statusCode(400)
                .body("type", org.hamcrest.Matchers.is("urn:asr:problem:missing-kvk-number"));

        assertThat(evidences.count()).as("a round without a KvK number persists nothing").isEqualTo(before);
        assertThat(AuditFixtures.countAll()).as("a round without a KvK number writes no audit record")
                .isEqualTo(auditBefore);
    }

    private UUID seed(String kvkNumber, Status target, UUID applicantUserId) {
        return seed(SCHEME_0106, kvkNumber, target, applicantUserId);
    }

    private UUID seed(SchemeUri scheme, String identifierValue, Status target, UUID applicantUserId) {
        var request = new OnboardingRequest();
        request.legalName = "Probe Co B.V.";
        request.applicantName = "Owen Owner";
        request.applicantEmail = "owen@probe.example";
        request.applicantUserId = applicantUserId;
        request.intakeCountry = "NL";
        request.submittedAt = Instant.now();
        OnboardingLifecycleSeed.driveTo(request, target);

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(scheme, identifierValue);
        identifier.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(identifier);

        QuarkusTransaction.requiringNew().run(() -> {
            identifiers.persist(identifier);
            repository.persist(request);
        });
        return request.id;
    }
}
