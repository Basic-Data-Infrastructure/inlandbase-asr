package org.bdinetwork.asr.attribute;

import java.util.List;
import java.util.UUID;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;

/// An integration test that pins the order an attribute hands its evidence back in: oldest attestation first. The order
/// holds whatever order Postgres returns the attestation rows in.
///
/// @implNote Each test moves the older attestation's row to a new physical location (a delete and re-insert of the same
///           values) and rewrites its evidence row, so an unordered read returns it last, and proves that precondition
///           before asserting. Moving the attestation row alone does not reorder the join Hibernate loads.
///           `entityManager` is an `Instance<...>` for the reason [AttestationRecordingIT] gives.
@QuarkusTest
@Tag("requires-database")
class AttestationOrderIT {

    private static final String JUDGED_CHECK_ID = "register.manual-judgement";

    @Inject
    EvidenceService evidenceService;

    @Inject
    Instance<EntityManager> entityManager;

    @Test
    @DisplayName("identifier evidence reloads oldest attestation first, whatever order the database returns")
    void identifierEvidence_reloadsOldestAttestationFirst() {
        var identifierId = QuarkusTransaction.requiringNew().call(() -> {
            var identifier = new LegalEntityIdentifier();
            identifier.identifierUri = new IdentifierUri(new SchemeUri("urn:bdi:legal-id:eori"),
                    UUID.randomUUID().toString());
            entityManager.get().persist(identifier);
            return identifier.id;
        });
        var older = QuarkusTransaction.requiringNew().call(() -> evidenceService.record(
                entityManager.get().find(LegalEntityIdentifier.class, identifierId), newEvidence(),
                List.of(AttestationType.IDENTITY)).id);
        var newer = QuarkusTransaction.requiringNew().call(() -> evidenceService.record(
                entityManager.get().find(LegalEntityIdentifier.class, identifierId), newEvidence(),
                List.of(AttestationType.IDENTITY)).id);

        moveToTheEnd(older, "legal_entity_identifier_id", identifierId);

        var reloaded = QuarkusTransaction.requiringNew().call(() -> ids(
                entityManager.get().find(LegalEntityIdentifier.class, identifierId).getEvidences()));
        assertThat(reloaded).containsExactly(older, newer);
    }

    @Test
    @DisplayName("decision attribute evidence reloads oldest attestation first, whatever order the database returns")
    void decisionAttributeEvidence_reloadsOldestAttestationFirst() {
        var attributeId = QuarkusTransaction.requiringNew().call(() -> {
            var attribute = new OnboardingDecisionAttribute();
            attribute.type = JUDGED_CHECK_ID;
            attribute.judgement = true;
            entityManager.get().persist(attribute);
            return attribute.id;
        });
        var older = QuarkusTransaction.requiringNew().call(() -> evidenceService.record(
                entityManager.get().find(OnboardingDecisionAttribute.class, attributeId), newEvidence(),
                List.of(AttestationType.JUDGED)).id);
        var newer = QuarkusTransaction.requiringNew().call(() -> evidenceService.record(
                entityManager.get().find(OnboardingDecisionAttribute.class, attributeId), newEvidence(),
                List.of(AttestationType.JUDGED)).id);

        moveToTheEnd(older, "onboarding_decision_attribute_id", attributeId);

        var reloaded = QuarkusTransaction.requiringNew().call(() -> ids(
                entityManager.get().find(OnboardingDecisionAttribute.class, attributeId).getEvidences()));
        assertThat(reloaded).containsExactly(older, newer);
    }

    private static NewEvidence newEvidence() {
        return new NewEvidence("ManualCheck", Evidence.Source.ByAdmin, Evidence.Status.Approved, null);
    }

    /// Moves the given evidence's rows behind the other evidence of the attribute. It then proves that an unordered
    /// read returns that evidence last.
    ///
    /// @implNote The attestation is deleted and re-inserted unchanged, so it gets a new tuple in the heap and in every
    ///           index, and its evidence row is rewritten. The unordered read joins the attribute's attestations to
    ///           their evidence, the shape Hibernate loads.
    private void moveToTheEnd(UUID evidenceId, String attributeColumn, UUID attributeId) {
        QuarkusTransaction.requiringNew().run(() -> {
            entityManager.get().createNativeQuery("""
                    WITH moved AS (DELETE FROM attestation WHERE evidence_id = :evidenceId RETURNING *)
                    INSERT INTO attestation SELECT * FROM moved""").setParameter("evidenceId", evidenceId)
                    .executeUpdate();
            entityManager.get()
                    .createNativeQuery("UPDATE evidence SET updated_by = gen_random_uuid() WHERE evidence_id = :id")
                    .setParameter("id", evidenceId).executeUpdate();
        });
        var unordered = QuarkusTransaction.requiringNew().call(() -> entityManager.get().createNativeQuery("""
                SELECT a.evidence_id FROM attestation a LEFT JOIN evidence e ON e.evidence_id = a.evidence_id
                WHERE a.%s = :id""".formatted(attributeColumn), UUID.class).setParameter("id", attributeId)
                .getResultList());
        assertThat(unordered).as("precondition: the database returns the older attestation last").last()
                .isEqualTo(evidenceId);
    }

    private static List<UUID> ids(List<Evidence> evidences) {
        return evidences.stream().map(evidence -> evidence.id).toList();
    }
}
