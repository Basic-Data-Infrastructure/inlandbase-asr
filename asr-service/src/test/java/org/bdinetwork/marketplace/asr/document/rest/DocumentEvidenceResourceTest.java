package org.bdinetwork.marketplace.asr.document.rest;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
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
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.document.CallerContext;
import org.bdinetwork.asr.document.DocumentService;
import org.bdinetwork.asr.document.DocumentTypes;
import org.bdinetwork.asr.document.NewDocument;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static java.util.Collections.emptySet;
import static org.hamcrest.CoreMatchers.is;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

@QuarkusTest
@Tag("requires-database")
class DocumentEvidenceResourceTest {

    private static final String REQUESTOR_UUID = "3e4f5061-7283-4d9e-9fa0-2b3c4d5e6f70";
    /// Hyphenated and longer than 30 characters, yet not a UUID: the shape a name-length guess would mistake for one.
    private static final String HYPHENATED_PRINCIPAL = "requestor-signed-in-under-a-long-name";

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Inject
    EvidenceRepository evidenceRepository;

    @Inject
    DocumentEvidenceRepository docEvidenceRepository;

    @Inject
    DocumentService documentService;

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void addEvidence_asRequestor_returns200_ok() {
        var request = createRequest("requestor", "12345678");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        given().multiPart("file", "test-evidence.pdf", "%PDF-1.4 PDF content".getBytes(), "application/pdf").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(200);
    }

    /// The API accepts a mandate on any identifier of the request, not only the one the frontend offers first.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void addEvidence_onAVatIdentifier_attestsSignatoryOnly() {
        var request = createRequest(UUID.nameUUIDFromBytes("requestor".getBytes(StandardCharsets.UTF_8)),
                IdentifierUri.of("urn:bdi:legal-id:vat:NL001234567B01"), "NL");
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        given().multiPart("file", "mandate.pdf", "%PDF-1.4 PDF content".getBytes(), "application/pdf").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", request.id,
                        identifierId)
                .then().statusCode(200);

        var attested = QuarkusTransaction.requiringNew()
                .call(() -> identifierRepository.findById(identifierId).getAttestations().stream()
                        .map(attestation -> attestation.evidence.type + ":" + attestation.attestationType).toList());
        org.assertj.core.api.Assertions.assertThat(attested).containsExactly(
                DocumentEvidenceTypes.EVIDENCE_TYPE + ":" + AttestationType.SIGNATORY);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void addEvidence_asRegularUser_returns403_forbidden() {
        given().multiPart("file", "test-evidence.pdf", "%PDF-1.4 PDF content".getBytes(), "application/pdf").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", UUID.randomUUID(),
                        UUID.randomUUID())
                .then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void downloadEvidenceDocument_asRequestor_returns200_ok() {
        var request = createRequest("requestor", "87654321");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        UUID evidenceId = setupDocumentEvidence(Objects.requireNonNull(request.applicantUserId), identifierId,
                "test-evidence.pdf", "PDF content");

        given().when()
                .get("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence/{evidenceId}/document",
                        requestId, identifierId, evidenceId)
                .then().statusCode(200).body(is("PDF content"));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void addEvidence_replacesRejectedPredecessor_marksPredecessorSuperseded() {
        var request = createRequest("requestor", "11223344");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        UUID predecessorId = setupDocumentEvidence(Objects.requireNonNull(request.applicantUserId), identifierId,
                "flagged.pdf", "old content");
        QuarkusTransaction.requiringNew().run(() -> {
            var predecessor = evidenceRepository.findById(predecessorId);
            predecessor.validationStatus = Evidence.Status.Rejected;
        });

        var newEvidenceId = given()
                .multiPart("file", "replacement.pdf", "%PDF-1.4 new content".getBytes(), "application/pdf").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(200).extract().path("id").toString();

        QuarkusTransaction.requiringNew().run(() -> {
            var predecessor = evidenceRepository.findById(predecessorId);
            org.assertj.core.api.Assertions.assertThat(predecessor.supersededAt).isNotNull();
            org.assertj.core.api.Assertions.assertThat(predecessor.supersededByEvidenceId)
                    .isEqualTo(UUID.fromString(newEvidenceId));
        });
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void addEvidence_secondUploadWithNoFlaggedPredecessor_leavesPendingEvidenceUntouched() {
        var request = createRequest("requestor", "44332211");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        UUID pendingId = setupDocumentEvidence(Objects.requireNonNull(request.applicantUserId), identifierId,
                "pending.pdf", "pending content");

        given().multiPart("file", "another.pdf", "%PDF-1.4 other content".getBytes(), "application/pdf").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(200);

        QuarkusTransaction.requiringNew().run(() -> {
            var pending = evidenceRepository.findById(pendingId);
            org.assertj.core.api.Assertions.assertThat(pending.supersededAt).isNull();
            org.assertj.core.api.Assertions.assertThat(pending.validationStatus).isEqualTo(Evidence.Status.Pending);
        });
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void addEvidence_disallowedMimeType_returns415_unsupportedMediaType() {
        var request = createRequest("requestor", "55667788");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        given().multiPart("file", "image.png", "%PDF-not-really".getBytes(), "image/png").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(415);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void addEvidence_pdfMimeTypeWithNonPdfContent_returns415_unsupportedMediaType() {
        var request = createRequest("requestor", "66778899");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        given().multiPart("file", "fake.pdf", "not a real pdf content".getBytes(), "application/pdf").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(415);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void addEvidence_oversizedPdf_returns413_payloadTooLarge() {
        var request = createRequest("requestor", "77889900");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        var largePdf = new byte[120];
        System.arraycopy("%PDF-".getBytes(StandardCharsets.US_ASCII), 0, largePdf, 0, 5);

        given().multiPart("file", "large.pdf", largePdf, "application/pdf").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(413);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void addEvidence_octetStreamPdfExtensionWithPdfMagicBytes_returns200_ok() {
        var request = createRequest("requestor", "88990011");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        given().multiPart("file", "fallback.pdf", "%PDF-1.4 content".getBytes(), "application/octet-stream").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(200);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void downloadEvidenceDocument_asRegularUser_returns403_forbidden() {
        given().when()
                .get("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence/{evidenceId}/document",
                        UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID())
                .then().statusCode(403);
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
        return createRequest(user, IdentifierUri.of("urn:iso6523:0106:" + kvk));
    }

    private OnboardingRequest createRequest(String user, IdentifierUri identifierUri) {
        return createRequest(UUID.nameUUIDFromBytes(user.getBytes(StandardCharsets.UTF_8)),
                identifierUri);
    }

    private OnboardingRequest createRequest(UUID applicantUserId, IdentifierUri identifierUri) {
        return createRequest(applicantUserId, identifierUri, null);
    }

    private OnboardingRequest createRequest(
            UUID applicantUserId,
            IdentifierUri identifierUri,
            @Nullable String intakeCountry) {
        var request = new OnboardingRequest();
        request.applicantUserId = applicantUserId;
        request.intakeCountry = intakeCountry;
        request.markCreated();
        request.transitionTo(OnboardingRequest.Status.InProgress);
        request.submittedAt = Instant.now();

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = identifierUri;
        request.addIdentifier(identifier);

        QuarkusTransaction.requiringNew().run(() -> {
            identifierRepository.persist(identifier);
            repository.persist(request);
        });
        return request;
    }

    /// The caller is derived through `RequestorActor`: a UUID principal acts as that UUID, so it owns a request stamped
    /// with it.
    @Test
    @TestSecurity(user = REQUESTOR_UUID, roles = Roles.REQUESTOR)
    void addEvidence_uuidPrincipal_actsAsThatUuid() {
        var request = createRequest(UUID.fromString(REQUESTOR_UUID), IdentifierUri.of("urn:iso6523:0106:12345601"));
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        given().multiPart("file", "test-evidence.pdf", "%PDF-1.4 PDF content".getBytes(), "application/pdf").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", request.id,
                        identifierId)
                .then().statusCode(200);
    }

    /// A principal that is not a UUID acts as the UUID hashed from its name, even one that looks like a UUID by length
    /// and hyphens.
    @Test
    @TestSecurity(user = HYPHENATED_PRINCIPAL, roles = Roles.REQUESTOR)
    void addEvidence_nonUuidPrincipal_actsAsNameBasedUuid() {
        var request = createRequest(UUID.nameUUIDFromBytes(HYPHENATED_PRINCIPAL.getBytes(StandardCharsets.UTF_8)),
                IdentifierUri.of("urn:iso6523:0106:12345602"));
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        given().multiPart("file", "test-evidence.pdf", "%PDF-1.4 PDF content".getBytes(), "application/pdf").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", request.id,
                        identifierId)
                .then().statusCode(200);
    }
}
