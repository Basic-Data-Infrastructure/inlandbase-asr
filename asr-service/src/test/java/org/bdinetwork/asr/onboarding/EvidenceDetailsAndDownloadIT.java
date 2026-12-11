package org.bdinetwork.asr.onboarding;

import java.io.ByteArrayInputStream;
import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.DocumentEvidenceRepository;
import org.bdinetwork.asr.attribute.entity.DocumentEvidence;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.EvidenceRepository;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.document.CallerContext;
import org.bdinetwork.asr.document.DocumentService;
import org.bdinetwork.asr.document.DocumentTypes;
import org.bdinetwork.asr.document.NewDocument;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.bdinetwork.marketplace.asr.eherkenning.EHerkenningEvidenceTypes;
import org.bdinetwork.marketplace.asr.eherkenning.internal.persistence.EHerkenningEvidence;
import org.bdinetwork.marketplace.asr.eherkenning.internal.persistence.EHerkenningEvidenceRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static java.util.Collections.emptySet;
import static org.hamcrest.CoreMatchers.is;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

@QuarkusTest
@Tag("requires-database")
class EvidenceDetailsAndDownloadIT {

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Inject
    EvidenceRepository evidenceRepository;

    @Inject
    EHerkenningEvidenceRepository ehEvidenceRepository;

    @Inject
    DocumentEvidenceRepository docEvidenceRepository;

    @Inject
    DocumentService documentService;

    @Test
    @DisplayName("Verify eHerkenning actingSubjectPseudonym and Document download")
    @TestSecurity(user = "alice", roles = "requestor")
    void verifyEvidenceDetailsAndDownload() {
        // 1. Setup a request for 'alice'
        var request = createRequest("alice", "12345678");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        // 2. Manually add eHerkenning evidence
        QuarkusTransaction.requiringNew().run(() -> {
            var identifier = identifierRepository.findById(identifierId);
            var evidence = new Evidence();
            evidence.type = EHerkenningEvidenceTypes.EVIDENCE_TYPE;
            evidence.validationStatus = Evidence.Status.Approved;
            evidence.source = Evidence.Source.Automatic;
            evidence.createdBy = UUID.randomUUID();
            identifier.addEvidence(evidence, Set.of(AttestationType.IDENTITY));
            evidenceRepository.persist(evidence);

            var eh = new EHerkenningEvidence();
            eh.evidence = evidence;
            eh.actingSubjectPseudonym = "pseudo-123";
            eh.assuranceLevel = "SUBSTANTIAL";
            ehEvidenceRepository.persist(eh);
        });

        // 3. Upload Document evidence — its response's own details.documentId must address the
        // stored document directly, not the evidence row (a distinct resource with a distinct id).
        var uploadResponse = given()
                .multiPart("file", "test-evidence.pdf", "%PDF-PDF content".getBytes(), "application/pdf")
                .when().post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(200).body("details.documentId", notNullValue()).extract();
        var evidenceId = uploadResponse.path("id").toString();
        var uploadedDocumentId = uploadResponse.path("details.documentId").toString();

        given().when().get("/v1/documents/{documentId}", uploadedDocumentId).then().statusCode(200)
                .contentType("application/pdf").body(is("%PDF-PDF content"));

        // 4. Verify Evidence Details (especially actingSubjectPseudonym)
        given().when()
                .get("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId, identifierId)
                .then().statusCode(200)
                .body("find { it.type == 'EHerkenning' }.details.actingSubjectPseudonym", is("pseudo-123"))
                .body("find { it.type == '" + DocumentEvidenceTypes.EVIDENCE_TYPE + "' }.details.fileName",
                        is("test-evidence.pdf"));

        // 4b. Verify evidence field on the main request
        given().when().get("/v1/onboarding-requests/{requestId}", requestId).then().statusCode(200)
                .body("evidenceDetails.details.actingSubjectPseudonym", is("pseudo-123"))
                // The read-one response is what the admin request-details screen sources its evidence rows
                // from — it must carry the stored document's id, not only its file name, or a View/Download
                // action has nothing to point at.
                .body("identifiers[0].evidences.find { it.type == '" + DocumentEvidenceTypes.EVIDENCE_TYPE
                        + "' }.details.documentId", notNullValue())
                // ...but, read by the applicant, names no uploader: only an admin sees names.
                .body("identifiers[0].evidences.find { it.type == '" + DocumentEvidenceTypes.EVIDENCE_TYPE
                        + "' }.createdBy", nullValue());

        // 5. Download document as owner
        given().when()
                .get("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence/{evidenceId}/document",
                        requestId, identifierId, evidenceId)
                .then().statusCode(200).contentType("application/pdf")
                .header("Content-Disposition", containsString("attachment"))
                .header("Content-Disposition", containsString("test-evidence.pdf")).body(is("%PDF-PDF content"));
    }

    @Test
    @DisplayName("Admin read-one response carries documentId for Document evidence")
    @TestSecurity(user = "admin", roles = "association-admin")
    void adminReadOneCarriesDocumentId() {
        var request = createRequest("carol", "11223344");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        setupDocumentEvidence(Objects.requireNonNull(request.applicantUserId), identifierId, "admin-view.pdf",
                "Admin view content");

        // The admin read-one projection (AdminOnboardingReqResp.forById) must carry the same documentId the
        // requestor's own read-one projection carries — this is the shape the admin request-details screen
        // actually consumes.
        given().when().get("/v1/onboarding-requests/{requestId}", requestId).then().statusCode(200)
                .body("identifiers[0].evidences.find { it.type == '" + DocumentEvidenceTypes.EVIDENCE_TYPE
                        + "' }.details.documentId", notNullValue())
                // ...and the uploader, by the sub the fake resolver knows no name for.
                .body("identifiers[0].evidences.find { it.type == '" + DocumentEvidenceTypes.EVIDENCE_TYPE
                        + "' }.createdBy.id",
                        is(request.applicantUserId.toString()));
    }

    @Test
    @DisplayName("Admin can download document evidence of any request")
    @TestSecurity(user = "admin", roles = "association-admin")
    void adminDownload() {
        var request = createRequest("bob", "87654321");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        UUID evidenceId = setupDocumentEvidence(Objects.requireNonNull(request.applicantUserId), identifierId,
                "admin-test.pdf", "Admin content");

        given().when()
                .get("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence/{evidenceId}/document",
                        requestId, identifierId, evidenceId)
                .then().statusCode(200).body(is("Admin content"));
    }

    @Test
    @DisplayName("Non-owner participant cannot download document")
    @TestSecurity(user = "eve", roles = "requestor")
    void nonOwnerCannotDownload() {
        var request = createRequest("bob", "87654322");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        UUID evidenceId = setupDocumentEvidence(Objects.requireNonNull(request.applicantUserId), identifierId,
                "eve-test.pdf", "Bob content");

        given().when()
                .get("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence/{evidenceId}/document",
                        requestId, identifierId, evidenceId)
                .then().statusCode(403);
    }

    /// A stored evidence row whose type string no core constant names reads back through the participant-facing
    /// evidence list, and `EvidenceDetailsSPI`'s "no provider supports this type" path yields empty `details`.
    ///
    /// @implNote The row is persisted directly rather than through `EvidenceService`, whose recording path refuses a
    ///           type no [org.bdinetwork.asr.attribute.EvidenceTypeCatalogue] declares: a plugin type ships its own
    ///           declaration before it can be recorded, and this test pins only the storage and read side.
    @Test
    @DisplayName("A stored type string core names nowhere reads back with empty details")
    @TestSecurity(user = "alice", roles = "requestor")
    void unknownPluginTypeRoundTripsWithEmptyDetails() {
        var request = createRequest("alice", "99999999");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        QuarkusTransaction.requiringNew().run(() -> {
            var identifier = identifierRepository.findById(identifierId);
            var evidence = new Evidence();
            evidence.type = "ThirdPartyKycCheck";
            evidence.validationStatus = Evidence.Status.Approved;
            evidence.source = Evidence.Source.Automatic;
            evidence.createdBy = UUID.randomUUID();
            identifier.addEvidence(evidence, Set.of(AttestationType.PRESENT));
            evidenceRepository.persist(evidence);
        });

        given().when()
                .get("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId, identifierId)
                .then().statusCode(200).body("[0].type", is("ThirdPartyKycCheck")).body("[0].details", is(Map.of()));
    }

    private UUID setupDocumentEvidence(UUID userId, UUID identifierId, String fileName, String content) {
        return QuarkusTransaction.requiringNew().call(() -> {
            var identifier = identifierRepository.findById(identifierId);

            // 1. Create Document
            var newDoc = new NewDocument(DocumentTypes.REGISTRY_EXTRACT, "application/pdf", fileName, null);
            var doc = documentService.store(new CallerContext(userId, emptySet()), newDoc,
                    new ByteArrayInputStream(content.getBytes()));

            // 2. Create Evidence
            var e = new Evidence();
            e.type = DocumentEvidenceTypes.EVIDENCE_TYPE;
            e.validationStatus = Evidence.Status.Pending;
            e.source = Evidence.Source.ByParticipant;
            e.createdBy = userId;
            identifier.addEvidence(e, Set.of(AttestationType.SIGNATORY));
            evidenceRepository.persist(e);

            // 3. Link them
            var docEv = new DocumentEvidence();
            docEv.evidence = e;
            docEv.documentId = doc.id();
            docEv.createdBy = userId;
            docEvidenceRepository.persist(docEv);

            return e.id;
        });
    }

    private OnboardingRequest createRequest(String user, String kvk) {
        var request = new OnboardingRequest();
        request.applicantUserId = UUID.nameUUIDFromBytes(user.getBytes());
        request.markCreated();
        request.transitionTo(OnboardingRequest.Status.InProgress);
        request.submittedAt = Instant.now();

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = IdentifierUri.of("urn:iso6523:0106:" + kvk);
        request.addIdentifier(identifier);

        QuarkusTransaction.requiringNew().run(() -> {
            identifierRepository.persist(identifier);
            repository.persist(request);
        });
        return request;
    }
}
