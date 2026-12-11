package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceService;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.NewEvidence;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.EvidenceRepository;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.internal.persistence.AuditRecordRepository;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;

import static io.restassured.RestAssured.given;
import static org.hamcrest.CoreMatchers.containsString;
import static org.hamcrest.CoreMatchers.is;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

@QuarkusTest
@Tag("requires-database")
class EvidenceIT {

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Inject
    EvidenceService evidenceService;

    @Inject
    EvidenceRepository evidenceRepository;

    @Inject
    AuditRecordRepository auditRecordRepository;

    @Inject
    ObjectMapper objectMapper;

    @Inject
    OnboardingFixtures fixtures;

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "alice", roles = "requestor")
    void changeEvidenceStatus() {
        // 1. Seed a request and upload evidence
        var request = createRequest("10000004");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        given().multiPart("file", "evidence.pdf", "%PDF-1.4 PDF content".getBytes(), "application/pdf").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(200);

        UUID evidenceId = identifierRepository.findById(identifierId).getEvidences().get(0).id;

        // 2. Change status
        QuarkusTransaction.requiringNew().run(() -> {
            evidenceService.changeStatus(evidenceId, Evidence.Status.Approved, "Checked the extract", "admin");
        });

        // 3. Verify status and audit record
        QuarkusTransaction.requiringNew().run(() -> {
            var evidence = evidenceRepository.findById(evidenceId);
            assertEquals(Evidence.Status.Approved, evidence.validationStatus);

            var audit = auditRecordRepository
                    .find("entityType = 'Evidence' and entityKey = ?1 and action = ?2", evidenceId.toString(),
                            Action.Modified)
                    .firstResult();
            assertNotNull(audit, "Audit record not found for evidence " + evidenceId);
            assertEquals("Evidence", audit.entityType);
            assertEquals(evidenceId.toString(), audit.entityKey);
            var change = objectMapper.convertValue(audit.payload, EvidenceService.StatusChange.class);
            assertEquals("validationStatus", change.field());
            assertEquals("Pending", change.from());
            assertEquals("Approved", change.to());
        });
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "alice", roles = "requestor")
    void uploadEvidence() {
        // 1. Seed a request owned by Alice
        var request = createRequest("10000001");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        // 2. Upload evidence
        given().multiPart("file", "evidence.pdf", "%PDF-1.4 PDF content".getBytes(), "application/pdf").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(200).body("id", notNullValue()).body("validationStatus", is("Pending"))
                .body("source", is("ByParticipant")).body("details.documentId", notNullValue())
                .body("details.fileName", is("evidence.pdf"))
                // Only an admin sees names, so the uploader's own response names no one.
                .body("createdBy", nullValue());
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "alice", roles = "requestor")
    void listEvidence() {
        // 1. Seed a request owned by Alice
        var request = createRequest("10000002");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        // 2. Upload evidence (needed to have something to list)
        given().multiPart("file", "evidence.pdf", "%PDF-1.4 PDF content".getBytes(), "application/pdf").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(200);

        // 3. List evidence
        given().when()
                .get("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId, identifierId)
                .then().statusCode(200).body("$", hasSize(1)).body("[0].source", is("ByParticipant"))
                .body("[0].details.fileName", is("evidence.pdf"));
    }

    // COMP-524: the three admin verdict endpoints, already wired
    // (OnboardingRequestResource#approveEvidence/rejectEvidence/expireEvidence)
    // — end-to-end through the REST layer, since that is the seam this
    // ticket's frontend calls.

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void approveEvidenceTransitionsPendingToApproved() {
        var request = createRequest("10000005");
        UUID requestId = request.id;
        UUID evidenceId = uploadEvidence(requestId, request.legalEntityIdentifiersViaJoin().iterator().next().id,
                "evidence.pdf");

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/approve", requestId,
                        evidenceId)
                .then().statusCode(204);

        QuarkusTransaction.requiringNew()
                .run(() -> assertEquals(Evidence.Status.Approved,
                        evidenceRepository.findById(evidenceId).validationStatus));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void rejectEvidenceTransitionsPendingToRejected() {
        var request = createRequest("10000006");
        UUID requestId = request.id;
        UUID evidenceId = uploadEvidence(requestId, request.legalEntityIdentifiersViaJoin().iterator().next().id,
                "evidence.pdf");

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/reject", requestId,
                        evidenceId)
                .then().statusCode(204);

        QuarkusTransaction.requiringNew()
                .run(() -> assertEquals(Evidence.Status.Rejected,
                        evidenceRepository.findById(evidenceId).validationStatus));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void expireEvidenceTransitionsApprovedToExpired() {
        var request = createRequest("10000007");
        UUID requestId = request.id;
        UUID evidenceId = uploadEvidence(requestId, request.legalEntityIdentifiersViaJoin().iterator().next().id,
                "evidence.pdf");
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/approve", requestId,
                        evidenceId)
                .then().statusCode(204);

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/expire", requestId,
                        evidenceId)
                .then().statusCode(204);

        QuarkusTransaction.requiringNew()
                .run(() -> assertEquals(Evidence.Status.Expired,
                        evidenceRepository.findById(evidenceId).validationStatus));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void expireRefusesAnEvidenceThatIsStillPending() {
        var request = createRequest("10000008");
        UUID requestId = request.id;
        UUID evidenceId = uploadEvidence(requestId, request.legalEntityIdentifiersViaJoin().iterator().next().id,
                "evidence.pdf");

        // No lifecycle edge leaves Pending via expire (only Approved -> Expired) — the illegal edge must 409,
        // not silently move the row or leave it unexplained.
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/expire", requestId,
                        evidenceId)
                .then().statusCode(409);

        QuarkusTransaction.requiringNew()
                .run(() -> assertEquals(Evidence.Status.Pending,
                        evidenceRepository.findById(evidenceId).validationStatus));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void rejectRefusesAnEvidenceAlreadyApproved() {
        var request = createRequest("10000009");
        UUID requestId = request.id;
        UUID evidenceId = uploadEvidence(requestId, request.legalEntityIdentifiersViaJoin().iterator().next().id,
                "evidence.pdf");
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/approve", requestId,
                        evidenceId)
                .then().statusCode(204);

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/reject", requestId,
                        evidenceId)
                .then().statusCode(409);
    }

    /// A signed-terms evidence row attests the request's decision attribute, not any identifier, and the generic
    /// verdict endpoints reach it all the same: they look evidence up through the attestations of every non-judgement
    /// attribute the request holds.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void termsSignatureEvidence_isApprovedThroughTheEvidenceEndpoint() {
        UUID requestId = createRequest("10000010").id;
        fixtures.acceptTerms(requestId);
        UUID evidenceId = recordTermsSignature(requestId);

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/approve", requestId,
                        evidenceId)
                .then().statusCode(204);

        QuarkusTransaction.requiringNew().run(() -> assertEquals(Evidence.Status.Approved,
                evidenceRepository.findById(evidenceId).validationStatus));
    }

    /// An evidence verdict grants or withdraws the support of its attestations only; the attribute's own status moves
    /// through the attribute lifecycle and nowhere else.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void evidenceVerdicts_leaveTheIdentifierStatusUnchanged() {
        var request = createRequest("10000012");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;
        var before = identifierStatus(identifierId);
        UUID approvedThenExpired = uploadEvidence(requestId, identifierId, "a.pdf");
        UUID rejected = uploadEvidence(requestId, identifierId, "b.pdf");

        assertVerdictsLeaveStatus(requestId, approvedThenExpired, rejected, before,
                () -> identifierStatus(identifierId));
    }

    /// [#evidenceVerdicts_leaveTheIdentifierStatusUnchanged], for evidence on a decision attribute.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void evidenceVerdicts_leaveTheDecisionAttributeStatusUnchanged() {
        UUID requestId = createRequest("10000013").id;
        fixtures.acceptTerms(requestId);
        var before = termsStatus(requestId);
        UUID approvedThenExpired = recordTermsSignature(requestId);
        UUID rejected = recordTermsSignature(requestId);

        assertVerdictsLeaveStatus(requestId, approvedThenExpired, rejected, before, () -> termsStatus(requestId));
    }

    /// One evidence verdict call: the verb posted to the evidence endpoint for `evidenceId`.
    private record VerdictCall(UUID evidenceId, String verb) {
    }

    /// Approves then expires `approvedThenExpired`, rejects `rejected`, and asserts after each call that
    /// `currentStatus` still reads `before`.
    private void assertVerdictsLeaveStatus(
            UUID requestId,
            UUID approvedThenExpired,
            UUID rejected,
            AttributeWithEvidence.Status before,
            Supplier<AttributeWithEvidence.Status> currentStatus) {
        var calls = List.of(new VerdictCall(approvedThenExpired, "approve"),
                new VerdictCall(approvedThenExpired, "expire"), new VerdictCall(rejected, "reject"));
        for (var call : calls) {
            given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                    .post("/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/" + call.verb(), requestId,
                            call.evidenceId())
                    .then().statusCode(204);
            assertEquals(before, currentStatus.get(), "after " + call.verb());
        }
    }

    private UUID recordTermsSignature(UUID requestId) {
        return QuarkusTransaction.requiringNew().call(() -> {
            var signed = Objects.requireNonNull(repository.findById(requestId).termsAndConditionsSigned());
            return evidenceService.record(signed, new NewEvidence(EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE,
                    Evidence.Source.ByParticipant, Evidence.Status.Pending, null, null),
                    Set.of(AttestationType.ACCEPTED)).id;
        });
    }

    private AttributeWithEvidence.Status identifierStatus(UUID identifierId) {
        return QuarkusTransaction.requiringNew()
                .call(() -> identifierRepository.findById(identifierId).validationStatus);
    }

    private AttributeWithEvidence.Status termsStatus(UUID requestId) {
        return QuarkusTransaction.requiringNew().call(() -> Objects
                .requireNonNull(repository.findById(requestId).termsAndConditionsSigned()).validationStatus);
    }

    @Test
    void approveEvidenceRefusesWithoutTheAdminRole() {
        // No @TestSecurity: an unauthenticated caller, exercising the endpoint's own @RolesAllowed guard rather than
        // the lifecycle edges above.
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/approve", UUID.randomUUID(),
                        UUID.randomUUID())
                .then().statusCode(401);
    }

    /// Seeds one Pending evidence row directly through the seam, bypassing the requestor-only upload REST endpoint
    /// (COMP-524's verdict tests run under an admin `@TestSecurity`, which that endpoint's own `@RolesAllowed`
    /// would refuse).
    private UUID uploadEvidence(UUID requestId, UUID identifierId, String fileName) {
        return QuarkusTransaction.requiringNew().call(() -> {
            var identifier = identifierRepository.findById(identifierId);
            var evidence = evidenceService.record(identifier, new NewEvidence(DocumentEvidenceTypes.EVIDENCE_TYPE,
                    Evidence.Source.ByParticipant, Evidence.Status.Pending, null, fileName),
                    Set.of(AttestationType.SIGNATORY));
            return evidence.id;
        });
    }

    private OnboardingRequest createRequest(String identifierValue) {
        var request = new OnboardingRequest();
        request.applicantUserId = UUID.nameUUIDFromBytes("alice".getBytes());
        request.markCreated();
        request.transitionTo(OnboardingRequest.Status.InProgress);
        request.submittedAt = Instant.now();

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = IdentifierUri.of("urn:iso6523:0106:" + identifierValue);
        request.addIdentifier(identifier);

        QuarkusTransaction.requiringNew().run(() -> {
            identifierRepository.persist(identifier);
            repository.persist(request);
        });
        return request;
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "alice", roles = "requestor")
    void uploadEvidenceDisallowedMimeType() {
        // 1. Seed a request owned by Alice
        var request = createRequest("10000003");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        // 2. Upload disallowed evidence
        given().multiPart("file", "test.exe", "MZ".getBytes(), "application/x-msdownload").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(415).body("detail", containsString(
                        "Content type 'application/x-msdownload' (normalized: 'application/x-msdownload') not allowed."));
    }
}
