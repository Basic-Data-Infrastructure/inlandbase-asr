package org.bdinetwork.asr.document;

import java.util.EnumMap;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Function;

import jakarta.inject.Inject;

import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.AuditFixtures;
import org.bdinetwork.asr.audit.AuditRecords;
import org.bdinetwork.asr.audit.dto.AuditEntryResp;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.response.Response;

/// Every read of a stored document, through any of the three routes, writes one `Document`/`Viewed` audit record for
/// the reader, and a read whose audit record cannot be written returns no bytes.
@QuarkusTest
@Tag("requires-database")
class DocumentReadAuditIT {

    private static final String APPLICANT = "document-read-applicant";
    private static final UUID APPLICANT_SUB = UUID.nameUUIDFromBytes(APPLICANT.getBytes());
    private static final String ADMIN = "document-read-admin";
    private static final UUID ADMIN_SUB = UUID.nameUUIDFromBytes(ADMIN.getBytes());
    private static final String CONTENT = "read-audit-document-bytes";

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    AuditRecords auditRecords;

    /// The three read routes, each as a request against a seeded document.
    private enum Route {
        IDENTIFIER_EVIDENCE(seed -> given().when().get(
                "/v1/onboarding-requests/{r}/identifiers/{i}/evidence/{e}/document", seed.requestId(),
                seed.identifierId(), seed.evidenceId()), true),
        COMPLIANCE_EVIDENCE(seed -> given().when().get("/v1/onboarding-requests/{r}/compliance/evidence/{e}/document",
                seed.requestId(), seed.evidenceId()), true),
        DOCUMENT(seed -> given().when().get("/v1/documents/{id}", seed.documentId()), false);

        private final Function<OnboardingFixtures.DocumentSeed, Response> request;
        private final boolean throughEvidence;

        Route(Function<OnboardingFixtures.DocumentSeed, Response> request, boolean throughEvidence) {
            this.request = request;
            this.throughEvidence = throughEvidence;
        }

        /// Seeds a document this route can read: the compliance route needs a real T&C signature evidence.
        OnboardingFixtures.DocumentSeed seed(OnboardingFixtures fixtures, String fileName) {
            return this == COMPLIANCE_EVIDENCE
                    ? fixtures.aRequestWithComplianceDocument(APPLICANT_SUB, fileName, CONTENT)
                    : fixtures.aRequestWithDocument(APPLICANT_SUB, fileName, CONTENT);
        }
    }

    @Test
    @DisplayName("an admin's read through each route writes exactly one Viewed record naming the file")
    @TestSecurity(user = ADMIN, roles = Roles.ASSOCIATION_ADMIN)
    void adminRead_writesOneViewedRecordPerRoute() {
        assertEachRouteWritesOneRecord(ADMIN_SUB);
    }

    @Test
    @DisplayName("an applicant's read through each route writes exactly one Viewed record naming the file")
    @TestSecurity(user = APPLICANT, roles = Roles.REQUESTOR)
    void applicantRead_writesOneViewedRecordPerRoute() {
        assertEachRouteWritesOneRecord(APPLICANT_SUB);
    }

    @Test
    @DisplayName("reading the same document three times writes three records")
    @TestSecurity(user = ADMIN, roles = Roles.ASSOCIATION_ADMIN)
    void threeReads_writeThreeRecords() {
        var seed = fixtures.aRequestWithDocument(APPLICANT_SUB, "three.pdf", CONTENT);

        for (int i = 0; i < 3; i++) {
            Route.DOCUMENT.request.apply(seed).then().statusCode(200);
        }

        assertThat(viewsOf(seed)).hasSize(3);
    }

    @Test
    @DisplayName("a read whose audit record cannot be written fails and returns no document bytes")
    @TestSecurity(user = ADMIN, roles = Roles.ASSOCIATION_ADMIN)
    void readWhoseAuditWriteFails_returnsNoBytes() {
        var seeds = new EnumMap<Route, OnboardingFixtures.DocumentSeed>(Route.class);
        for (var route : Route.values()) {
            seeds.put(route, route.seed(fixtures, "doomed.pdf"));
        }

        AuditFixtures.failEveryRecord();
        for (var route : Route.values()) {
            var response = route.request.apply(Objects.requireNonNull(seeds.get(route)));

            assertThat(response.statusCode()).as(route.name()).isGreaterThanOrEqualTo(500);
            assertThat(response.asString()).as(route.name()).doesNotContain(CONTENT);
        }
    }

    private void assertEachRouteWritesOneRecord(UUID reader) {
        for (var route : Route.values()) {
            var seed = route.seed(fixtures, route.name().toLowerCase() + ".pdf");

            route.request.apply(seed).then().statusCode(200);

            List<AuditEntryResp> views = viewsOf(seed);
            assertThat(views).as(route.name()).hasSize(1);
            var view = views.getFirst();
            assertThat(view.performedBy()).as(route.name()).isEqualTo(reader.toString());
            var payload = Objects.requireNonNull(view.payload());
            assertThat(payload.get("fileName").asText()).isEqualTo(route.name().toLowerCase() + ".pdf");
            if (route.throughEvidence) {
                assertThat(payload.get("evidenceId").asText()).as(route.name()).isEqualTo(seed.evidenceId().toString());
            } else {
                assertThat(payload.hasNonNull("evidenceId")).as(route.name()).isFalse();
            }
        }
    }

    private static Response viaCompliance(UUID requestId, UUID evidenceId) {
        return given().when().get("/v1/onboarding-requests/{r}/compliance/evidence/{e}/document", requestId,
                evidenceId);
    }

    @Test
    @DisplayName("an identifier evidence of the same request through the compliance route is a 404 with no audit record")
    @TestSecurity(user = ADMIN, roles = Roles.ASSOCIATION_ADMIN)
    void identifierEvidenceThroughComplianceRoute_isNotFoundAndUnaudited() {
        var seed = fixtures.aRequestWithDocument(APPLICANT_SUB, "identifier.pdf", CONTENT);
        fixtures.acceptTerms(seed.requestId());

        var response = viaCompliance(seed.requestId(), seed.evidenceId());

        assertThat(response.statusCode()).isEqualTo(404);
        assertThat(response.asString()).doesNotContain(CONTENT);
        assertThat(viewsOf(seed)).isEmpty();
    }

    @Test
    @DisplayName("another request's compliance evidence through this request is a 404 with no audit record, for an admin")
    @TestSecurity(user = ADMIN, roles = Roles.ASSOCIATION_ADMIN)
    void foreignComplianceEvidence_asAdmin_isNotFoundAndUnaudited() {
        assertForeignComplianceEvidenceIsNotFound();
    }

    @Test
    @DisplayName("another request's compliance evidence through this request is a 404 with no audit record, for the applicant")
    @TestSecurity(user = APPLICANT, roles = Roles.REQUESTOR)
    void foreignComplianceEvidence_asApplicant_isNotFoundAndUnaudited() {
        assertForeignComplianceEvidenceIsNotFound();
    }

    private void assertForeignComplianceEvidenceIsNotFound() {
        var own = fixtures.aRequestWithComplianceDocument(APPLICANT_SUB, "own.pdf", CONTENT);
        var foreign = fixtures.aRequestWithComplianceDocument(UUID.randomUUID(), "foreign.pdf", CONTENT);

        var foreignResponse = viaCompliance(own.requestId(), foreign.evidenceId());
        var unknownResponse = viaCompliance(own.requestId(), UUID.randomUUID());

        assertThat(foreignResponse.statusCode()).isEqualTo(404);
        assertThat(foreignResponse.asString()).doesNotContain(CONTENT);
        assertThat(viewsOf(foreign)).isEmpty();
        // Indistinguishable from an unknown evidence id: same status, no document bytes.
        assertThat(unknownResponse.statusCode()).isEqualTo(foreignResponse.statusCode());
        assertThat(unknownResponse.asString()).doesNotContain(CONTENT);
    }

    @Test
    @DisplayName("an unknown evidence id through the compliance route is a 404")
    @TestSecurity(user = ADMIN, roles = Roles.ASSOCIATION_ADMIN)
    void unknownEvidenceThroughComplianceRoute_isNotFound() {
        var seed = fixtures.aRequestWithComplianceDocument(APPLICANT_SUB, "known.pdf", CONTENT);

        assertThat(viaCompliance(seed.requestId(), UUID.randomUUID()).statusCode()).isEqualTo(404);
        assertThat(viewsOf(seed)).isEmpty();
    }

    @Test
    @DisplayName("a request with no T&C-signed attribute is a 404 through the compliance route")
    @TestSecurity(user = ADMIN, roles = Roles.ASSOCIATION_ADMIN)
    void requestWithoutSignedTerms_isNotFound() {
        var seed = fixtures.aRequestWithDocument(APPLICANT_SUB, "unsigned.pdf", CONTENT);

        assertThat(viaCompliance(seed.requestId(), seed.evidenceId()).statusCode()).isEqualTo(404);
        assertThat(viewsOf(seed)).isEmpty();
    }

    private List<AuditEntryResp> viewsOf(OnboardingFixtures.DocumentSeed seed) {
        return auditRecords.listForEntity("Document", seed.documentId().toString()).stream()
                .filter(entry -> entry.action() == Action.Viewed).toList();
    }
}
