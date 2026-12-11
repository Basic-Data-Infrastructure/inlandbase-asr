package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceService;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.audit.internal.persistence.AuditRecordRepository;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingDecisionAttributeRepository;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.anyOf;
import static org.hamcrest.Matchers.is;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

@QuarkusTest
@Tag("requires-database")
class AttributeLifecycleIT {

    private static final SchemeUri EUID = new SchemeUri("urn:bdi:legal-id:euid");

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Inject
    OnboardingDecisionAttributeRepository signedRepository;

    @Inject
    AuditRecordRepository auditRecordRepository;

    @Inject
    ObjectMapper objectMapper;

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = "association-admin")
    void verifyIdentifier() {
        // 1. Seed a request
        var request = createRequest("20000001");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        // 2. Verify identifier
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/verify", requestId, identifierId)
                .then().statusCode(204);

        // 3. Verify status and audit record
        QuarkusTransaction.requiringNew().run(() -> {
            var identifier = identifierRepository.findById(identifierId);
            assertEquals(AttributeWithEvidence.Status.Verified, identifier.validationStatus);

            var audit = auditRecordRepository
                    .find("entityType = 'LegalEntityIdentifier' and entityKey = ?1", identifierId.toString())
                    .firstResult();
            assertNotNull(audit, "Audit record not found for identifier " + identifierId);
            assertEquals("LegalEntityIdentifier", audit.entityType);
            assertEquals(identifierId.toString(), audit.entityKey);
            var change = objectMapper.convertValue(audit.payload, EvidenceService.StatusChange.class);
            assertEquals("validationStatus", change.field());
            assertEquals("Pending", change.from());
            assertEquals("Verified", change.to());
        });
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = "association-admin")
    void rejectIdentifier() {
        // 1. Seed a request
        var request = createRequest("20000002");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        // 2. Reject identifier
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/reject", requestId, identifierId)
                .then().statusCode(204);

        // 3. Verify status
        QuarkusTransaction.requiringNew().run(() -> {
            var identifier = identifierRepository.findById(identifierId);
            assertEquals(AttributeWithEvidence.Status.Rejected, identifier.validationStatus);
        });
    }

    /// The GUI path COMP-420 exists for: an admin's Yes answer on the identifier criterion writes `validationStatus =
    /// Verified` through the same endpoint [#verifyIdentifier], and the very next evaluation read reports
    /// `identifier.euid.verified = SATISFIED` — so the admin no longer needs an override for it on approval (mirrors
    /// `OnboardingEvaluationEndpointTest.get_repeatedAfterDataChange_recomputes`, but through the REST write instead of
    /// a direct DB mutation).
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = "association-admin")
    void verifyIdentifier_thenEvaluationReportsSatisfied() {
        var request = createBeRequest("0200000005");
        UUID requestId = request.id;
        UUID identifierId = request.legalEntityIdentifiersViaJoin().stream()
                .filter(identifier -> identifier.identifierUri.scheme().equals(EUID)).findFirst()
                .orElseThrow().id;

        given().when()
                .get("/v1/onboarding-requests/{requestId}/evaluation", requestId)
                .then().statusCode(200)
                .body("checks.find { it.checkId == 'identifier.euid.verified' }.outcome", is("PENDING"));

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/verify", requestId, identifierId)
                .then().statusCode(204);

        given().when()
                .get("/v1/onboarding-requests/{requestId}/evaluation", requestId)
                .then().statusCode(200)
                .body("checks.find { it.checkId == 'identifier.euid.verified' }.outcome", is("SATISFIED"));
    }

    /// The signed terms are answered like every other decision, on the decisions route; no compliance write route is
    /// left beside it.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "admin", roles = "association-admin")
    void complianceVerifyAndReject_areNoLongerRoutes() {
        var requestId = createRequestWithCompliance("20000003").id;

        for (var action : new String[] { "verify", "reject" }) {
            given().when().post("/v1/onboarding-requests/{requestId}/compliance/" + action, requestId).then()
                    .statusCode(anyOf(is(404), is(405)));
        }
        QuarkusTransaction.requiringNew().run(() -> assertEquals(AttributeWithEvidence.Status.Pending,
                Objects.requireNonNull(repository.findById(requestId).termsAndConditionsSigned()).validationStatus));
    }

    /// Like [#createRequest], but intake-countried BE and carrying a pending EUID beside the pending KBO number, so
    /// `CtnBeOnboardingEvaluator` applies and `identifier.euid.verified` appears on the checklist — the Default
    /// Evaluator (no country) does not carry that check.
    private OnboardingRequest createBeRequest(String identifierValue) {
        var request = new OnboardingRequest();
        request.applicantUserId = UUID.nameUUIDFromBytes("alice".getBytes());
        request.legalName = "Attribute Lifecycle Probe B.V.";
        request.applicantName = "Alice Probe";
        request.applicantEmail = "alice@probe.example";
        request.intakeCountry = "BE";
        request.street = "Kade";
        request.houseNumber = "5";
        request.postalCode = "1011AB";
        request.city = "Brussels";
        request.markCreated();
        request.transitionTo(OnboardingRequest.Status.NeedsReview);
        request.submittedAt = Instant.now();

        var kbo = new LegalEntityIdentifier();
        kbo.identifierUri = IdentifierUri.of("urn:iso6523:0208:" + identifierValue);
        kbo.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(kbo);
        var euid = new LegalEntityIdentifier();
        euid.identifierUri = new IdentifierUri(EUID, "BEKBOBCE." + identifierValue);
        euid.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(euid);

        QuarkusTransaction.requiringNew().run(() -> {
            identifierRepository.persist(kbo);
            identifierRepository.persist(euid);
            repository.persist(request);
        });
        return request;
    }

    private OnboardingRequest createRequest(String identifierValue) {
        var request = new OnboardingRequest();
        request.applicantUserId = UUID.nameUUIDFromBytes("alice".getBytes());
        request.markCreated();
        request.transitionTo(OnboardingRequest.Status.NeedsReview);
        request.submittedAt = Instant.now();

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = IdentifierUri.of("urn:iso6523:0106:" + identifierValue);
        identifier.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(identifier);

        QuarkusTransaction.requiringNew().run(() -> {
            identifierRepository.persist(identifier);
            repository.persist(request);
        });
        return request;
    }

    private OnboardingRequest createRequestWithCompliance(String identifierValue) {
        var request = createRequest(identifierValue);
        QuarkusTransaction.requiringNew().run(() -> {
            var r = repository.findById(request.id);
            var signed = new OnboardingDecisionAttribute();
            signed.type = OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED;
            signed.validationStatus = AttributeWithEvidence.Status.Pending;
            r.addDecisionAttribute(signed);
            signedRepository.persist(signed);
        });
        return repository.findById(request.id);
    }
}
