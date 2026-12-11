package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.AuditRecords;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.security.runtime.QuarkusPrincipal;
import io.quarkus.security.runtime.QuarkusSecurityIdentity;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestIdentityAssociation;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.path.json.JsonPath;

/// An applicant whose Terms and Conditions signature the administrator rejected, and whose request was sent back, signs
/// again: the renewed acceptance records a new `Pending` signature that supersedes the rejected one, whether it signs
/// the same version or a newer one published since, so `terms.signed` is satisfied and the resubmit reaches review. A
/// renewed acceptance over a live `Pending` or `Approved` signature of the current version records nothing new; one over
/// an `Expired` signature supersedes it, as over a `Rejected` one; an `Approved` signature of an older version stays
/// standing beside the new one.
///
/// Drives the real REST routes of both actors, switching the caller between the applicant and the administrator.
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
class TermsRenewedAfterRejectionIT {

    private static final String LOCALE = "en";
    private static final String VERSION = "1.0-renewed-after-rejection";
    private static final String NEXT_VERSION = "2.0-renewed-after-rejection";
    private static final String REQUESTS = "/v1/onboarding-requests/{requestId}";
    private static final String NL_EDIT = "/v1/onboarding/ctn-nl/{requestId}";
    private static final String TERMS_SIGNED = "terms.signed";

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    TestIdentityAssociation testIdentity;

    @Inject
    AuditRecords auditRecords;

    private final UUID owner = UUID.randomUUID();

    @BeforeEach
    void publishTerms() {
        fixtures.deleteAllOnboardingData();
        fixtures.ensureCurrentTerms(LOCALE, VERSION);
    }

    @AfterEach
    void retractTerms() {
        fixtures.retractAllCurrentTerms();
    }

    @Test
    void renewedAcceptanceAfterRejection_supersedesTheRejectedSignature_andResubmitReachesReview() {
        var requestId = submittedWithTermsAccepted();
        var rejected = onlySignatureId(requestId);
        asAdmin();
        post(REQUESTS + "/evidence/{evidenceId}/reject", requestId, rejected);
        sendBack(requestId);

        asApplicant();
        acceptTerms(requestId);
        given().when().post(REQUESTS + "/resubmit", requestId).then().log().ifValidationFails()
                .statusCode(204);

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.NeedsReview);

        var signatures = signatures(requestId);
        assertThat(signatures).hasSize(2);
        var renewed = signatures.stream().filter(s -> !s.id().equals(rejected)).findFirst().orElseThrow();
        var predecessor = signatures.stream().filter(s -> s.id().equals(rejected)).findFirst().orElseThrow();
        assertThat(renewed.status()).isEqualTo(Evidence.Status.Pending);
        assertThat(renewed.version()).isEqualTo(VERSION);
        assertThat(renewed.superseded()).isFalse();
        assertThat(predecessor.status()).isEqualTo(Evidence.Status.Rejected);
        assertThat(predecessor.superseded()).isTrue();
        assertThat(predecessor.supersededBy()).isEqualTo(renewed.id());
        assertSupersessionAudited(renewed.id(), rejected);

        asAdmin();
        assertThat(checkOutcome(requestId, TERMS_SIGNED)).isEqualTo("SATISFIED");
        assertSupersededOnTheWire(requestId, rejected, renewed.id());

        asApplicant();
        assertSupersededOnTheWire(requestId, rejected, renewed.id());
    }

    @Test
    void renewedAcceptance_overAPendingSignature_recordsNoNewSignature() {
        var requestId = submittedWithTermsAccepted();
        asAdmin();
        sendBack(requestId);

        asApplicant();
        acceptTerms(requestId);

        assertThat(signatures(requestId)).singleElement()
                .satisfies(s -> assertThat(s.status()).isEqualTo(Evidence.Status.Pending));
    }

    @Test
    void renewedAcceptance_overAnApprovedSignature_recordsNoNewSignature() {
        var requestId = submittedWithTermsAccepted();
        asAdmin();
        post(REQUESTS + "/evidence/{evidenceId}/approve", requestId, onlySignatureId(requestId));
        sendBack(requestId);

        asApplicant();
        acceptTerms(requestId);

        assertThat(signatures(requestId)).singleElement()
                .satisfies(s -> assertThat(s.status()).isEqualTo(Evidence.Status.Approved));
    }

    @Test
    void renewedAcceptance_overAnExpiredSignature_supersedesTheExpiredSignature() {
        var requestId = submittedWithTermsAccepted();
        var expired = onlySignatureId(requestId);
        asAdmin();
        post(REQUESTS + "/evidence/{evidenceId}/approve", requestId, expired);
        expire(requestId, expired);
        sendBack(requestId);

        asApplicant();
        acceptTerms(requestId);

        var signatures = signatures(requestId);
        assertThat(signatures).hasSize(2);
        var renewed = signatures.stream().filter(s -> !s.id().equals(expired)).findFirst().orElseThrow();
        var predecessor = signatures.stream().filter(s -> s.id().equals(expired)).findFirst().orElseThrow();
        assertThat(renewed.status()).isEqualTo(Evidence.Status.Pending);
        assertThat(renewed.superseded()).isFalse();
        assertThat(predecessor.status()).isEqualTo(Evidence.Status.Expired);
        assertThat(predecessor.supersededBy()).isEqualTo(renewed.id());
    }

    @Test
    void renewedAcceptance_ofANewerVersion_supersedesTheRejectedSignatureOfTheOlderVersion() {
        var requestId = submittedWithTermsAccepted();
        var rejected = onlySignatureId(requestId);
        asAdmin();
        post(REQUESTS + "/evidence/{evidenceId}/reject", requestId, rejected);
        sendBack(requestId);
        fixtures.ensureCurrentTerms(LOCALE, NEXT_VERSION);

        asApplicant();
        acceptTerms(requestId);
        given().when().post(REQUESTS + "/resubmit", requestId).then().log().ifValidationFails()
                .statusCode(204);

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.NeedsReview);

        var signatures = signatures(requestId);
        assertThat(signatures).hasSize(2);
        var renewed = signatures.stream().filter(s -> !s.id().equals(rejected)).findFirst().orElseThrow();
        var predecessor = signatures.stream().filter(s -> s.id().equals(rejected)).findFirst().orElseThrow();
        assertThat(renewed.status()).isEqualTo(Evidence.Status.Pending);
        assertThat(renewed.version()).isEqualTo(NEXT_VERSION);
        assertThat(renewed.superseded()).isFalse();
        assertThat(predecessor.status()).isEqualTo(Evidence.Status.Rejected);
        assertThat(predecessor.version()).isEqualTo(VERSION);
        assertThat(predecessor.superseded()).isTrue();
        assertThat(predecessor.supersededBy()).isEqualTo(renewed.id());
        assertSupersessionAudited(renewed.id(), rejected);

        asAdmin();
        assertSupersededOnTheWire(requestId, rejected, renewed.id());

        asApplicant();
        assertSupersededOnTheWire(requestId, rejected, renewed.id());
    }

    @Test
    void renewedAcceptance_ofANewerVersion_leavesTheApprovedSignatureOfTheOlderVersionStanding() {
        var requestId = submittedWithTermsAccepted();
        var approved = onlySignatureId(requestId);
        asAdmin();
        post(REQUESTS + "/evidence/{evidenceId}/approve", requestId, approved);
        sendBack(requestId);
        fixtures.ensureCurrentTerms(LOCALE, NEXT_VERSION);

        asApplicant();
        acceptTerms(requestId);

        var signatures = signatures(requestId);
        assertThat(signatures).hasSize(2);
        var older = signatures.stream().filter(s -> s.id().equals(approved)).findFirst().orElseThrow();
        var newer = signatures.stream().filter(s -> !s.id().equals(approved)).findFirst().orElseThrow();
        assertThat(older.status()).isEqualTo(Evidence.Status.Approved);
        assertThat(older.superseded()).isFalse();
        assertThat(newer.status()).isEqualTo(Evidence.Status.Pending);
        assertThat(newer.version()).isEqualTo(NEXT_VERSION);
        assertThat(newer.superseded()).isFalse();
        assertThat(auditRecords.listForEntity("Evidence", newer.id().toString()))
                .as("no supersession is audited when nothing is superseded")
                .noneMatch(r -> {
                    var payload = r.payload();
                    return payload != null && payload.hasNonNull("supersededEvidenceId");
                });
    }

    /// Moves an Approved signature along the evidence lifecycle's `Approved -> Expired` edge. No route expires a
    /// signature, so the fixture writes the status directly.
    private void expire(UUID requestId, UUID evidenceId) {
        fixtures.withRequestDo(requestId,
                request -> Objects.requireNonNull(request.termsAndConditionsSigned()).getEvidences().stream()
                        .filter(e -> e.id.equals(evidenceId)).findFirst()
                        .orElseThrow().validationStatus = Evidence.Status.Expired);
    }

    /// A Created request the applicant accepts the terms on and submits, so its single signature is a real,
    /// version-linked `Pending` one recorded by the edit route.
    private UUID submittedWithTermsAccepted() {
        var requestId = fixtures.aRequest().ownedBy(owner).withoutSignedTermsAndConditions().in(Status.Created).id;
        asApplicant();
        acceptTerms(requestId);
        given().when().post(REQUESTS + "/submit", requestId).then().log().ifValidationFails().statusCode(204);
        return requestId;
    }

    private void acceptTerms(UUID requestId) {
        given().contentType(ContentType.JSON)
                .body(Map.of("legalName", "Renewal Probe B.V.", "applicantName", "Fiona Fixture", "street", "Kade",
                        "houseNumber", "5", "postalCode", "1011AB", "city", "Amsterdam", "countryCode", "NL",
                        "signedTermsAndConditions", true))
                .when().put(NL_EDIT, requestId).then().statusCode(204);
    }

    private void sendBack(UUID requestId) {
        given().contentType(ContentType.JSON).body(Map.of("note", "Please accept the terms again")).when()
                .post(REQUESTS + "/send-back", requestId).then().statusCode(204);
    }

    private void post(String path, UUID requestId, UUID evidenceId) {
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(path, requestId, evidenceId).then().statusCode(204);
    }

    private UUID onlySignatureId(UUID requestId) {
        var signatures = signatures(requestId);
        assertThat(signatures).as("signatures on request %s", requestId).hasSize(1);
        return signatures.getFirst().id();
    }

    /// Every non-deleted Terms and Conditions signature evidence on the request's terms attribute.
    private List<Signature> signatures(UUID requestId) {
        return fixtures.withRequest(requestId,
                request -> Objects.requireNonNull(request.termsAndConditionsSigned()).getEvidences().stream()
                        .filter(e -> EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE.equals(e.type) && !e.deleted)
                        .map(e -> new Signature(e.id, e.validationStatus, e.supersededAt != null,
                                e.supersededByEvidenceId,
                                e.termsAndConditionsSignature == null ? null
                                        : e.termsAndConditionsSignature.termsAndConditions.version))
                        .toList());
    }

    private record Signature(
            UUID id,
            Evidence.Status status,
            boolean superseded,
            @Nullable UUID supersededBy,
            @Nullable String version) {
    }

    /// The renewed signature carries the audit record the document Replace path writes: `Added` by the applicant,
    /// naming the Terms and Conditions file and the signature it supersedes.
    private void assertSupersessionAudited(UUID renewed, UUID superseded) {
        assertThat(auditRecords.listForEntity("Evidence", renewed.toString()))
                .filteredOn(r -> r.action() == Action.Added).singleElement().satisfies(record -> {
                    assertThat(record.performedBy()).isEqualTo(owner.toString());
                    var payload = Objects.requireNonNull(record.payload(), "audit record carries a payload");
                    assertThat(payload.get("supersededEvidenceId").asText()).isEqualTo(superseded.toString());
                    assertThat(payload.get("fileName").asText()).isEqualTo("terms-" + LOCALE + ".pdf");
                });
    }

    /// The request read of whoever is the caller — the admin shape or the applicant shape — lists the rejected
    /// signature with `supersededAt` set and the renewed one without it.
    private void assertSupersededOnTheWire(UUID requestId, UUID rejected, UUID renewed) {
        var body = given().when().get(REQUESTS, requestId).then().statusCode(200).extract().jsonPath();
        assertThat(evidenceField(body, rejected, "supersededAt")).isNotNull();
        assertThat(evidenceField(body, rejected, "supersededByEvidenceId")).isEqualTo(renewed.toString());
        assertThat(evidenceField(body, renewed, "supersededAt")).isNull();
    }

    private static @Nullable Object evidenceField(JsonPath body, UUID evidenceId, String field) {
        List<Map<String, Object>> evidences = body.getList("termsAndConditionsSigned.evidences");
        return evidences.stream().filter(e -> evidenceId.toString().equals(e.get("id"))).findFirst()
                .orElseThrow(() -> new AssertionError("No evidence " + evidenceId + " on the wire")).get(field);
    }

    private String checkOutcome(UUID requestId, String checkId) {
        var body = given().when().get(REQUESTS + "/evaluation", requestId).then().statusCode(200).extract()
                .jsonPath();
        int index = body.getList("checks.checkId", String.class).indexOf(checkId);
        assertThat(index).as("the evaluation declares %s", checkId).isNotNegative();
        return body.getList("checks.outcome", String.class).get(index);
    }

    private void asApplicant() {
        testIdentity.setTestIdentity(QuarkusSecurityIdentity.builder()
                .setPrincipal(new QuarkusPrincipal(owner.toString())).addRoles(Set.of(Roles.REQUESTOR)).build());
    }

    private void asAdmin() {
        testIdentity.setTestIdentity(QuarkusSecurityIdentity.builder().setPrincipal(new QuarkusPrincipal("admin"))
                .addRoles(Set.of(Roles.ASSOCIATION_ADMIN)).build());
    }
}
