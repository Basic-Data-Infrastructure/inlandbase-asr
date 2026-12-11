package org.bdinetwork.asr.attribute.internal;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceAudience;
import org.bdinetwork.asr.attribute.EvidenceService;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.participant.entity.Participant;
import org.bdinetwork.marketplace.asr.eherkenning.EHerkenningEvidenceTypes;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.hibernate.orm.panache.Panache;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;

/// Pins the decision that the control-evidence reads of [EvidenceService] skip soft-deleted evidence and return the
/// newest remaining eHerkenning evidence, so every screen and the submit gate see the same row.
@QuarkusTest
@Tag("requires-database")
class EvidenceServiceLatestControlEvidenceTest {

    @Inject
    EvidenceService evidenceService;

    @Test
    @DisplayName("A soft-deleted newer evidence is ignored: the details summarise the older approved one")
    void evidenceDetailsFor_newerEvidenceSoftDeleted_summarisesTheOlderApprovedOne() {
        var identifierId = persistIdentifier();
        var older = persistEvidence(identifierId, Evidence.Status.Approved, false);
        var deletedNewer = persistEvidence(identifierId, Evidence.Status.Rejected, true);
        assertThat(deletedNewer.createdAt).isAfter(older.createdAt);

        var summary = QuarkusTransaction.requiringNew()
                .call(() -> evidenceService.evidenceDetailsFor(List.of(reload(identifierId)), EvidenceAudience.Admin));

        assertThat(summary).isNotNull();
        assertThat(summary.matched()).isTrue();
        assertThat(summary.flagged()).isFalse();
        assertThat(summary.verifiedAt()).isEqualTo(older.createdAt);
    }

    @Test
    @DisplayName("A soft-deleted newer evidence is ignored: the grouped read maps to the older approved one")
    void latestControlEvidence_newerEvidenceSoftDeleted_summarisesTheOlderApprovedOne() {
        var identifierId = persistIdentifier();
        var older = persistEvidence(identifierId, Evidence.Status.Approved, false);
        var deletedNewer = persistEvidence(identifierId, Evidence.Status.Rejected, true);
        assertThat(deletedNewer.createdAt).isAfter(older.createdAt);
        var requestId = UUID.randomUUID();

        var summaries = QuarkusTransaction.requiringNew()
                .call(() -> evidenceService.latestControlEvidence(Map.of(requestId, List.of(reload(identifierId)))));

        assertThat(summaries).containsOnlyKeys(requestId);
        assertThat(summaries).extractingByKey(requestId).satisfies(summary -> {
            assertThat(summary.matched()).isTrue();
            assertThat(summary.verifiedAt()).isEqualTo(older.createdAt);
        });
    }

    @Test
    @DisplayName("Without deleted evidence the details summarise the newest one")
    void evidenceDetailsFor_noDeletedEvidence_newestWins() {
        var identifierId = persistIdentifier();
        var older = persistEvidence(identifierId, Evidence.Status.Approved, false);
        var newer = persistEvidence(identifierId, Evidence.Status.Rejected, false);
        assertThat(newer.createdAt).isAfter(older.createdAt);

        var summary = QuarkusTransaction.requiringNew()
                .call(() -> evidenceService.evidenceDetailsFor(List.of(reload(identifierId)), EvidenceAudience.Admin));

        assertThat(summary).isNotNull();
        assertThat(summary.flagged()).isTrue();
        assertThat(summary.verifiedAt()).isEqualTo(newer.createdAt);
    }

    @Test
    @DisplayName("Without deleted evidence the grouped read maps to the newest one")
    void latestControlEvidence_noDeletedEvidence_newestWins() {
        var identifierId = persistIdentifier();
        var older = persistEvidence(identifierId, Evidence.Status.Approved, false);
        var newer = persistEvidence(identifierId, Evidence.Status.Rejected, false);
        assertThat(newer.createdAt).isAfter(older.createdAt);
        var requestId = UUID.randomUUID();

        var summaries = QuarkusTransaction.requiringNew()
                .call(() -> evidenceService.latestControlEvidence(Map.of(requestId, List.of(reload(identifierId)))));

        assertThat(summaries).containsOnlyKeys(requestId);
        assertThat(summaries).extractingByKey(requestId).satisfies(summary -> {
            assertThat(summary.flagged()).isTrue();
            assertThat(summary.verifiedAt()).isEqualTo(newer.createdAt);
        });
    }

    private static LegalEntityIdentifier reload(UUID identifierId) {
        return Panache.getEntityManager().find(LegalEntityIdentifier.class, identifierId);
    }

    private static UUID persistIdentifier() {
        return QuarkusTransaction.requiringNew().call(() -> {
            var entityManager = Panache.getEntityManager();
            var participant = new Participant();
            participant.status = Participant.Status.Active;
            entityManager.persist(participant);

            var identifier = new LegalEntityIdentifier();
            participant.addIdentifier(identifier);
            identifier.identifierUri = IdentifierUri.of("urn:iso6523:0106:70145679");
            entityManager.persist(identifier);
            return identifier.id;
        });
    }

    /// Persists evidence in its own transaction, so each row gets a later creation timestamp than the one before.
    private static Evidence persistEvidence(UUID identifierId, Evidence.Status status, boolean deleted) {
        return QuarkusTransaction.requiringNew().call(() -> {
            var entityManager = Panache.getEntityManager();
            var evidence = new Evidence();
            evidence.type = EHerkenningEvidenceTypes.EVIDENCE_TYPE;
            evidence.source = Evidence.Source.ByParticipant;
            evidence.validationStatus = status;
            evidence.deleted = deleted;
            entityManager.persist(evidence);
            reload(identifierId).addEvidence(evidence, List.of(AttestationType.IDENTITY));
            return evidence;
        });
    }
}
