package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceService;
import org.bdinetwork.asr.attribute.NewEvidence;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.AuditRecords;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.dto.RecordJudgementReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import com.fasterxml.jackson.databind.ObjectMapper;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.endsWith;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// Removing one attestation through `DELETE {requestId}/evidence/{evidenceId}/attestations/{attestationId}`: the
/// attestation goes, and the evidence, its status and its other attestations stay.
@QuarkusTest
@Tag("requires-database")
class AttestationRemovalIT {

    private static final String ADMIN_SUB = "0b6a4f0e-3c1d-4f7a-9d2e-5a8b7c6d1e21";

    private static final String REMOVE_PATH = "/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/attestations/{attestationId}";

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    EvidenceService evidenceService;

    @Inject
    OnboardingJudgements judgements;

    @Inject
    AuditRecords auditRecords;

    @Inject
    ObjectMapper objectMapper;

    @Test
    @TestSecurity(user = ADMIN_SUB, roles = Roles.ASSOCIATION_ADMIN)
    @DisplayName("remove one attestation -> evidence, status, other attestations stay; audited")
    void removeAttestation_deletesOnlyThatAttestation_andAuditsIt() {
        UUID requestId = fixtures.aRequest().withoutVerificationOnFile().in(OnboardingRequest.Status.NeedsReview).id;
        UUID evidenceId = recordApprovedEvidence(requestId,
                Set.of(AttestationType.SIGNATORY, AttestationType.IDENTITY));
        UUID identifierId = fixtures.withRequest(requestId, request -> identifier(request).id);
        UUID removed = attestationOfType(requestId, AttestationType.SIGNATORY);
        var before = attestationIds(requestId);

        given().when().delete(REMOVE_PATH, requestId, evidenceId, removed).then().statusCode(204);

        assertThat(attestationIds(requestId)).containsExactlyInAnyOrderElementsOf(
                before.stream().filter(id -> !id.equals(removed)).toList());
        fixtures.withRequestDo(requestId, request -> {
            var kept = identifier(request).getAttestations().stream()
                    .filter(attestation -> attestation.evidence.id.equals(evidenceId)).toList();
            assertThat(kept).extracting(attestation -> attestation.attestationType)
                    .containsExactly(AttestationType.IDENTITY);
            assertThat(kept.getFirst().evidence.validationStatus).isEqualTo(Evidence.Status.Approved);
        });
        var trail = auditRecords.listForEntity("Attestation", removed.toString());
        assertThat(trail).singleElement().satisfies(audit -> {
            assertThat(audit.action()).isEqualTo(Action.Deleted);
            assertThat(audit.performedBy()).isEqualTo(ADMIN_SUB);
            assertThat(objectMapper.convertValue(audit.payload(), EvidenceService.AttestationRemoval.class))
                    .isEqualTo(new EvidenceService.AttestationRemoval(evidenceId, identifierId,
                            AttestationType.SIGNATORY));
        });
    }

    @Test
    @TestSecurity(user = ADMIN_SUB, roles = Roles.ASSOCIATION_ADMIN)
    @DisplayName("attestation of another request -> 404, attestation stays")
    void removeAttestation_ofAnotherRequest_isNotFound() {
        UUID ownerId = fixtures.aRequest().in(OnboardingRequest.Status.NeedsReview).id;
        UUID otherId = fixtures.aRequest().in(OnboardingRequest.Status.NeedsReview).id;
        UUID evidenceId = recordApprovedEvidence(ownerId, Set.of(AttestationType.SIGNATORY));
        UUID attestationId = attestationOfType(ownerId, AttestationType.SIGNATORY);

        given().when().delete(REMOVE_PATH, otherId, evidenceId, attestationId).then().statusCode(404);

        assertThat(attestationIds(ownerId)).contains(attestationId);
    }

    @Test
    @TestSecurity(user = ADMIN_SUB, roles = Roles.ASSOCIATION_ADMIN)
    @DisplayName("attestation of another evidence of the same request -> 404, both evidences keep theirs")
    void removeAttestation_ofAnotherEvidenceOfTheSameRequest_isNotFound() {
        UUID requestId = fixtures.aRequest().in(OnboardingRequest.Status.NeedsReview).id;
        Set<String> attestationTypes = Set.of(AttestationType.SIGNATORY, AttestationType.IDENTITY);
        UUID owningEvidenceId = recordApprovedEvidence(requestId, attestationTypes);
        UUID otherEvidenceId = recordApprovedEvidence(requestId, attestationTypes);
        var owningBefore = fixtures.attestationIdsOf(owningEvidenceId);
        var otherBefore = fixtures.attestationIdsOf(otherEvidenceId);
        assertThat(owningBefore).hasSize(2);
        assertThat(otherBefore).hasSize(2);

        given().when().delete(REMOVE_PATH, requestId, otherEvidenceId, owningBefore.getFirst()).then()
                .statusCode(404);

        assertThat(fixtures.attestationIdsOf(owningEvidenceId)).containsExactlyInAnyOrderElementsOf(owningBefore);
        assertThat(fixtures.attestationIdsOf(otherEvidenceId)).containsExactlyInAnyOrderElementsOf(otherBefore);
    }

    /// Attestation removal reaches the same attributes as the evidence verdict endpoints, and those leave a judgement
    /// attribute out: an admin judgement is expired through its own endpoint, never taken apart here.
    @Test
    @TestSecurity(user = ADMIN_SUB, roles = Roles.ASSOCIATION_ADMIN)
    @DisplayName("attestation of an admin judgement -> 404, attestation stays")
    void removeAttestation_ofAJudgement_isNotFound() {
        UUID requestId = fixtures.aRequest().country("ZZ").in(OnboardingRequest.Status.NeedsReview).id;
        UUID judgementId = judgements.recordJudgement(requestId, "register.manual-judgement",
                new Actor(UUID.fromString(ADMIN_SUB)),
                new RecordJudgementReq(Verdict.Approved, "Verified by phone.", null))
                .evidenceId();
        var before = fixtures.attestationIdsOf(judgementId);
        assertThat(before).hasSize(1);

        given().when().delete(REMOVE_PATH, requestId, judgementId, before.getFirst()).then().statusCode(404);

        assertThat(fixtures.attestationIdsOf(judgementId)).isEqualTo(before);
    }

    /// A closed request's evidence is read-only: an admission hands its attribute rows to the Participant, so removing
    /// an attestation afterwards would edit the participant register from the request.
    @ParameterizedTest(name = "{0}")
    @EnumSource(value = OnboardingRequest.Status.class, names = { "Approved", "Declined", "Cancelled", "Archived" })
    @TestSecurity(user = ADMIN_SUB, roles = Roles.ASSOCIATION_ADMIN)
    void removeAttestation_onAClosedRequest_isNotEditable_andTheAttestationStays(OnboardingRequest.Status closed) {
        UUID requestId = fixtures.aRequest().in(closed).id;
        UUID evidenceId = recordApprovedEvidence(requestId, Set.of(AttestationType.SIGNATORY));
        UUID attestationId = fixtures.attestationIdsOf(evidenceId).getFirst();

        given().when().delete(REMOVE_PATH, requestId, evidenceId, attestationId).then().statusCode(409)
                .body("type", endsWith("not-editable"));

        assertThat(attestationIds(requestId)).contains(attestationId);
    }

    private List<UUID> attestationIds(UUID requestId) {
        return fixtures.withRequest(requestId, request -> identifier(request).getAttestations().stream()
                .map(attestation -> attestation.id).toList());
    }

    private UUID recordApprovedEvidence(UUID requestId, Set<String> attestationTypes) {
        return fixtures.withRequest(requestId,
                request -> evidenceService.record(identifier(request),
                        new NewEvidence(DocumentEvidenceTypes.EVIDENCE_TYPE, Evidence.Source.ByParticipant,
                                Evidence.Status.Approved, null, "extract.pdf"),
                        attestationTypes).id);
    }

    private UUID attestationOfType(UUID requestId, String attestationType) {
        return fixtures.withRequest(requestId,
                request -> identifier(request).getAttestations().stream()
                        .filter(attestation -> attestation.attestationType.equals(attestationType)
                                && attestation.evidence.type.equals(DocumentEvidenceTypes.EVIDENCE_TYPE))
                        .map(attestation -> attestation.id).findFirst().orElseThrow());
    }

    private static LegalEntityIdentifier identifier(OnboardingRequest request) {
        return request.legalEntityIdentifiersViaJoin().iterator().next();
    }
}
