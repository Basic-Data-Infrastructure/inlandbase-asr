package org.bdinetwork.asr.onboarding;

import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.AuditFixtures;
import org.bdinetwork.asr.audit.AuditRecorder;
import org.bdinetwork.asr.audit.AuditRecords;
import org.bdinetwork.asr.audit.dto.AuditEntryResp;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.notNullValue;
import static org.hamcrest.Matchers.nullValue;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.Response;

/// An applicant's document upload or replacement writes one Evidence/Added audit record, in the upload's own
/// transaction, and the request's Activity feed shows it as `evidence-uploaded` or `evidence-replaced`.
@QuarkusTest
@Tag("requires-database")
class EvidenceUploadActivityIT {

    private static final String APPLICANT = "evidence-upload-activity-applicant";
    private static final UUID APPLICANT_SUB = UUID.nameUUIDFromBytes(APPLICANT.getBytes(StandardCharsets.UTF_8));
    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");
    private static final String ENTITY = "Evidence";

    private static final AtomicInteger NUMBER_SEQUENCE = new AtomicInteger(
            ThreadLocalRandom.current().nextInt(0, 900_000));

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    AuditRecords auditRecords;

    @Inject
    AuditRecorder auditRecorder;

    @Inject
    OnboardingTransitions transitions;

    @Test
    @DisplayName("a first mandate upload writes one Added record on the new evidence, by the uploader, naming the file")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void firstMandateUpload_writesOneAddedRecord() {
        var request = seed(OnboardingRequest.Status.InProgress);

        var evidenceId = upload(request, null, "mandate.pdf");

        var records = auditRecords.listForEntity(ENTITY, evidenceId.toString());
        assertThat(records).hasSize(1);
        var record = records.getFirst();
        assertThat(record.action()).isEqualTo(Action.Added);
        assertThat(record.performedBy()).isEqualTo(APPLICANT_SUB.toString());
        assertThat(payloadOf(record).get("fileName").asText()).isEqualTo("mandate.pdf");
        assertThat(payloadOf(record).hasNonNull("supersededEvidenceId")).isFalse();
    }

    @Test
    @DisplayName("a first register-extract upload writes one Added record on the new evidence")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void firstRegisterExtractUpload_writesOneAddedRecord() {
        var request = seed(OnboardingRequest.Status.InProgress);

        var evidenceId = upload(request, "register-extract", "extract.pdf");

        var records = auditRecords.listForEntity(ENTITY, evidenceId.toString());
        assertThat(records).hasSize(1);
        assertThat(records.getFirst().action()).isEqualTo(Action.Added);
        assertThat(records.getFirst().performedBy()).isEqualTo(APPLICANT_SUB.toString());
        assertThat(payloadOf(records.getFirst()).get("fileName").asText()).isEqualTo("extract.pdf");
    }

    @Test
    @DisplayName("replacing a rejected document writes one Added record naming the superseded evidence, and none on it")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void replacingARejectedDocument_namesTheSupersededEvidence() {
        var request = seed(OnboardingRequest.Status.InProgress);
        var first = upload(request, null, "first.pdf");
        verdict(request.id, first, "reject");
        var before = auditRecords.listForEntity(ENTITY, first.toString()).size();

        var replacement = upload(request, null, "second.pdf");

        assertReplacementRecord(replacement, first, "second.pdf");
        assertThat(auditRecords.listForEntity(ENTITY, first.toString())).hasSize(before);
    }

    @Test
    @DisplayName("replacing an expired document writes one Added record naming the superseded evidence, and none on it")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void replacingAnExpiredDocument_namesTheSupersededEvidence() {
        var request = seed(OnboardingRequest.Status.InProgress);
        var first = upload(request, null, "first.pdf");
        verdict(request.id, first, "approve");
        verdict(request.id, first, "expire");
        var before = auditRecords.listForEntity(ENTITY, first.toString()).size();

        var replacement = upload(request, null, "second.pdf");

        assertReplacementRecord(replacement, first, "second.pdf");
        assertThat(auditRecords.listForEntity(ENTITY, first.toString())).hasSize(before);
    }

    @Test
    @DisplayName("an upload fails, and persists no evidence, when its audit record cannot be written")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void uploadWhoseAuditWriteFails_persistsNothing() {
        var request = seed(OnboardingRequest.Status.InProgress);

        AuditFixtures.failEveryRecord();
        var response = post(request, null, "doomed.pdf");

        assertThat(response.statusCode()).isGreaterThanOrEqualTo(500);
        assertThat(evidenceCountOf(request)).isZero();
    }

    @Test
    @DisplayName("the feed lists the upload and the replacement newest first, by file name, alongside the verdict")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void feed_listsUploadAndReplacementNewestFirst() {
        var request = seed(OnboardingRequest.Status.InProgress);
        var first = upload(request, null, "first.pdf");
        verdict(request.id, first, "reject");
        upload(request, null, "second.pdf");

        var feed = given().when().get("/v1/onboarding-requests/{id}/activity", request.id).then().statusCode(200)
                .body("find { it.kind == 'evidence-uploaded' }.fileName", equalTo("first.pdf"))
                .body("find { it.kind == 'evidence-replaced' }.fileName", equalTo("second.pdf"))
                .body("find { it.kind == 'evidence-uploaded' }.actorName", nullValue())
                .body("find { it.kind == 'evidence-uploaded' }.actorResolution", equalTo("FormerUser"))
                .body("find { it.kind == 'evidence-uploaded' }.occurredAt", notNullValue())
                .body("find { it.kind == 'evidence-replaced' }.actorName", nullValue())
                .body("find { it.kind == 'evidence-replaced' }.actorResolution", equalTo("FormerUser"))
                .body("find { it.kind == 'evidence-replaced' }.occurredAt", notNullValue()).extract().jsonPath()
                .getList("kind", String.class);

        assertThat(feed).containsExactly("evidence-replaced", "evidence-rejected", "evidence-uploaded");
    }

    @Test
    @DisplayName("an Evidence record of an unrecognised shape is left out of the feed, the other entries stay")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void unrecognisedEvidencePayload_isOmittedFromTheFeed() {
        var request = seed(OnboardingRequest.Status.InProgress);
        var evidenceId = upload(request, null, "first.pdf");
        QuarkusTransaction.requiringNew().run(() -> {
            auditRecorder.record(ENTITY, evidenceId.toString(), Action.Added, APPLICANT_SUB.toString(),
                    null,
                    Map.of("foo", "bar"));
            auditRecorder.record(ENTITY, evidenceId.toString(), Action.Modified, APPLICANT_SUB.toString(),
                    null,
                    Map.of("foo", "bar"));
        });

        var kinds = given().when().get("/v1/onboarding-requests/{id}/activity", request.id).then().statusCode(200)
                .extract().jsonPath().getList("kind", String.class);

        assertThat(kinds).containsExactly("evidence-uploaded");
    }

    @Test
    @DisplayName("upload, reject and send back, then a replacement and a resubmit: both uploads are in the feed")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void testersScenario_showsBothUploads() {
        var request = seed(OnboardingRequest.Status.Created);
        var owner = new Actor(APPLICANT_SUB);
        var first = upload(request, null, "first.pdf");
        transitions.submit(request.id, owner);
        verdict(request.id, first, "reject");
        transitions.sendBack(request.id, new Actor(UUID.randomUUID()), "Please attach a valid mandate");
        upload(request, null, "second.pdf");
        transitions.resubmit(request.id, owner);

        var kinds = given().when().get("/v1/onboarding-requests/{id}/activity", request.id).then().statusCode(200)
                .extract().jsonPath().getList("kind", String.class);

        assertThat(kinds).containsExactly("needs-review", "evidence-replaced", "sent-back", "evidence-rejected",
                "needs-review", "evidence-uploaded");
    }

    private void assertReplacementRecord(UUID replacement, UUID superseded, String fileName) {
        var records = auditRecords.listForEntity(ENTITY, replacement.toString());
        assertThat(records).hasSize(1);
        assertThat(records.getFirst().action()).isEqualTo(Action.Added);
        assertThat(payloadOf(records.getFirst()).get("fileName").asText()).isEqualTo(fileName);
        assertThat(payloadOf(records.getFirst()).get("supersededEvidenceId").asText()).isEqualTo(superseded.toString());
    }

    private static JsonNode payloadOf(AuditEntryResp record) {
        return Objects.requireNonNull(record.payload(), "audit record carries a payload");
    }

    private Response post(OnboardingRequest request, @Nullable String kind, String fileName) {
        var spec = given().multiPart("file", fileName, "%PDF-1.4 probe".getBytes(StandardCharsets.US_ASCII),
                "application/pdf");
        if (kind != null) {
            spec = spec.multiPart("kind", kind);
        }
        return spec.when().post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", request.id,
                identifierOf(request));
    }

    private UUID upload(OnboardingRequest request, @Nullable String kind, String fileName) {
        return UUID.fromString(post(request, kind, fileName).then().statusCode(200).extract().path("id"));
    }

    private static void verdict(UUID requestId, UUID evidenceId, String action) {
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/" + action, requestId,
                        evidenceId)
                .then().statusCode(204);
    }

    private int evidenceCountOf(OnboardingRequest request) {
        return fixtures.withRequest(request.id,
                managed -> managed.legalEntityIdentifiersViaJoin().iterator().next().getEvidences().size());
    }

    private static UUID identifierOf(OnboardingRequest request) {
        return request.legalEntityIdentifiersViaJoin().iterator().next().id;
    }

    private OnboardingRequest seed(OnboardingRequest.Status status) {
        return fixtures.aRequest().legalName("Upload Activity Probe NV").country("BE").ownedBy(APPLICANT_SUB)
                .identifier(KBO, uniqueKboNumber(), AttributeWithEvidence.Status.Pending).withoutRegisterExtract()
                .in(status);
    }

    private static String uniqueKboNumber() {
        var body = String.format("06%06d", NUMBER_SEQUENCE.incrementAndGet() % 1_000_000);
        var checkDigits = 97 - (Integer.parseInt(body) % 97);
        return body + String.format("%02d", checkDigits);
    }
}
