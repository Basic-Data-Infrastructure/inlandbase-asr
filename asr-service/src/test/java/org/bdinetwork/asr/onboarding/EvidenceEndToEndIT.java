package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.CoreMatchers.is;
import static org.hamcrest.Matchers.hasSize;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

@QuarkusTest
@Tag("requires-database")
class EvidenceEndToEndIT {

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Test
    @DisplayName("Full flow: upload evidence with various MIME types and aliases (ADR-00021)")
    @TestSecurity(user = "alice", roles = "requestor")
    void uploadEvidenceFlow() {
        // 1. Setup a request for 'alice'
        var request = createRequest("alice", "20000001");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        // 2. Upload standard PDF
        given().multiPart("file", "standard.pdf", "%PDF-1.4 standard content".getBytes(), "application/pdf").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(200).body("source", is("ByParticipant")).body("validationStatus", is("Pending"));

        // 3. Upload PDF with charset (common client behavior)
        given().multiPart("file", "with-charset.pdf", "%PDF-1.4 with-charset content".getBytes(),
                "application/pdf; charset=UTF-8").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(200);

        // 4. Upload PDF with x-pdf alias
        given().multiPart("file", "alias.pdf", "%PDF-1.4 alias content".getBytes(), "application/x-pdf").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(200);

        // 5. Upload PDF as octet-stream (fallback via extension)
        given().multiPart("file", "fallback.pdf", "%PDF-1.4 fallback content".getBytes(), "application/octet-stream")
                .when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId,
                        identifierId)
                .then().statusCode(200);

        // 6. Verify all 4 evidence items are recorded
        given().when()
                .get("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", requestId, identifierId)
                .then().statusCode(200).body("$", hasSize(4));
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
