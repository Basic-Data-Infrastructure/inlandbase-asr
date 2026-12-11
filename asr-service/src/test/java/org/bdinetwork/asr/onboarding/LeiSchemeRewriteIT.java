package org.bdinetwork.asr.onboarding;

import java.io.IOException;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.sql.Types;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import javax.sql.DataSource;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;

import org.bdinetwork.asr.testsupport.RolledBackTransaction;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// Re-runs the exact SQL file the LEI scheme changeset includes against raw rows (a booted test database has already
/// migrated past it): an identifier stored under the old scheme `urn:bdi:legal-id:lei` reads back under
/// `urn:iso6523:0199`, and an old+new pair of the same LEI is merged deterministically instead of left as two rows.
@QuarkusTest
@Tag("requires-database")
class LeiSchemeRewriteIT {

    private static final String REWRITE_SQL = "/db/changelog/bdi-core/sql/024-rewrite-lei-scheme.sql";

    private static final String OLD = "urn:bdi:legal-id:lei:";

    private static final String NEW = "urn:iso6523:0199:";

    private static final Instant BASE = Instant.parse("2025-01-10T09:00:00Z");

    /// `Instance<DataSource>` because the no-docker profile deactivates the datasource bean.
    @Inject
    Instance<DataSource> dataSource;

    private RolledBackTransaction transaction;

    private Connection connection;

    @BeforeEach
    void openTransaction() throws SQLException {
        transaction = RolledBackTransaction.open(dataSource.get());
        connection = transaction.connection();
    }

    @AfterEach
    void rollBack() throws SQLException {
        transaction.close();
    }

    @Test
    void identifierStoredUnderTheOldScheme_readsBackUnderTheNewOne() throws Exception {
        var lei = uniqueLei();
        var id = insertIdentifier(OLD + lei);
        var other = insertIdentifier("urn:iso6523:0106:" + lei);

        runRewrite();

        assertThat(uriOf(id)).isEqualTo(NEW + lei);
        assertThat(uriOf(other)).isEqualTo("urn:iso6523:0106:" + lei);
    }

    @Test
    void blockedWritesOfAnEnrichmentRun_nameTheNewScheme() throws Exception {
        var runId = UUID.randomUUID();
        var requestId = insertRequest(insertParticipant());
        try (var statement = connection.prepareStatement("""
                insert into enrichment_run (enrichment_run_id, onboarding_request_id, trigger_kind, status,
                                            blocked_writes, created_at, is_deleted)
                values (?, ?, 'REVIEW', 'CONFLICT', ?::jsonb, ?, false)
                """)) {
            statement.setObject(1, runId);
            statement.setObject(2, requestId);
            statement.setString(3, "[{\"scheme\":\"urn:bdi:legal-id:lei\",\"value\":\"X\"}]");
            statement.setTimestamp(4, Timestamp.from(BASE));
            statement.execute();
        }

        runRewrite();

        try (var statement = connection
                .prepareStatement("select blocked_writes::text from enrichment_run where enrichment_run_id = ?")) {
            statement.setObject(1, runId);
            try (var rows = statement.executeQuery()) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getString(1)).contains("urn:iso6523:0199").doesNotContain("urn:bdi:legal-id:lei");
            }
        }
    }

    /// One organisation holding the same LEI in both forms ends with one live row and one live link: with nothing to
    /// tell the rows apart, the new-form row survives and the old one is retired.
    @Test
    void sameLeiInBothFormsInOneOrganisation_endsWithOneLiveRowAndOneLiveLink() throws Exception {
        var lei = uniqueLei();
        var oldId = insertIdentifier(OLD + lei);
        var newId = insertIdentifier(NEW + lei);
        var participant = insertParticipant();
        linkParticipant(participant, oldId);
        linkParticipant(participant, newId);

        runRewrite();

        assertThat(liveIdentifierIds(NEW + lei)).containsExactly(newId);
        assertThat(liveLinks(participant)).containsExactly(newId);
        assertThat(isDeleted(oldId)).isTrue();
    }

    /// The merge never crosses organisations: each keeps its own row, so one's status changes never reach the other.
    @Test
    void sameLeiHeldByTwoOrganisations_eachKeepsItsOwnRow() throws Exception {
        var lei = uniqueLei();
        var oldId = insertIdentifier(OLD + lei);
        var newId = insertIdentifier(NEW + lei);
        var holdsOld = insertParticipant();
        linkParticipant(holdsOld, oldId);
        var holdsNew = insertParticipant();
        linkParticipant(holdsNew, newId);

        runRewrite();

        assertThat(liveLinks(holdsOld)).containsExactly(oldId);
        assertThat(liveLinks(holdsNew)).containsExactly(newId);
        assertThat(liveIdentifierIds(NEW + lei)).containsExactlyInAnyOrder(oldId, newId);
    }

    /// A row shared by two organisations is merged only for the one that also holds the other form; the other keeps the
    /// shared row, now under the new scheme, and the row stays live because it is still linked.
    @Test
    void rowSharedWithAnotherOrganisation_staysLiveForIt() throws Exception {
        var lei = uniqueLei();
        var oldId = insertIdentifier(OLD + lei);
        var newId = insertIdentifier(NEW + lei);
        var bothForms = insertParticipant();
        linkParticipant(bothForms, oldId);
        linkParticipant(bothForms, newId);
        var onlyOld = insertParticipant();
        linkParticipant(onlyOld, oldId);

        runRewrite();

        assertThat(liveLinks(bothForms)).containsExactly(newId);
        assertThat(liveLinks(onlyOld)).containsExactly(oldId);
        assertThat(uriOf(oldId)).isEqualTo(NEW + lei);
        assertThat(isDeleted(oldId)).isFalse();
    }

    /// A Verified old-form row outranks a Pending new-form one: the organisation keeps its verified LEI (and with it
    /// the LEI in its legal_identifiers claim), under the new scheme.
    @Test
    void verifiedOldFormRow_survivesAPendingNewFormOne() throws Exception {
        var lei = uniqueLei();
        var oldId = insertIdentifier(OLD + lei, "Verified");
        var newId = insertIdentifier(NEW + lei, "Pending");
        var participant = insertParticipant();
        linkParticipant(participant, oldId);
        linkParticipant(participant, newId);

        runRewrite();

        assertThat(liveLinks(participant)).containsExactly(oldId);
        assertThat(uriOf(oldId)).isEqualTo(NEW + lei);
        assertThat(isDeleted(newId)).isTrue();
    }

    /// Between two equally verified rows, the one carrying live attestations (the GLEIF derived evidence) survives, so
    /// identifier.lei.verified keeps its evidence and GLEIF is not run again.
    @Test
    void attestedRow_survivesAnUnattestedOne() throws Exception {
        var lei = uniqueLei();
        var oldId = insertIdentifier(OLD + lei);
        var newId = insertIdentifier(NEW + lei);
        attestDerived(oldId);
        var participant = insertParticipant();
        linkParticipant(participant, oldId);
        linkParticipant(participant, newId);

        runRewrite();

        assertThat(liveLinks(participant)).containsExactly(oldId);
        assertThat(isDeleted(newId)).isTrue();
    }

    /// A Participant and its onboarding request are one organisation (admission links both to the same rows): the
    /// request's own duplicate links collapse to one, and the Participant's old-form link follows the survivor.
    @Test
    void onboardingRequestAndItsParticipant_mergeAsOneOrganisation() throws Exception {
        var lei = uniqueLei();
        var oldId = insertIdentifier(OLD + lei);
        var newId = insertIdentifier(NEW + lei);
        var participant = insertParticipant();
        var request = insertRequest(participant);
        linkRequest(request, oldId);
        linkRequest(request, newId);
        linkParticipant(participant, oldId);

        runRewrite();

        assertThat(liveRequestLinks(request)).containsExactly(newId);
        assertThat(liveLinks(participant)).containsExactly(newId);
        assertThat(isDeleted(oldId)).isTrue();
    }

    /// A request with no Participant yet is its own organisation.
    @Test
    void requestWithoutParticipant_mergesItsOwnDuplicates() throws Exception {
        var lei = uniqueLei();
        var oldId = insertIdentifier(OLD + lei);
        var newId = insertIdentifier(NEW + lei);
        var request = insertRequest(null);
        linkRequest(request, oldId);
        linkRequest(request, newId);

        runRewrite();

        assertThat(liveRequestLinks(request)).containsExactly(newId);
        assertThat(isDeleted(oldId)).isTrue();
    }

    /// A Verified intake row outranks a Pending GLEIF row, but the GLEIF row's derived attestation must not be stranded
    /// on the retired row: the survivor takes it over, so the derivation is still found and GLEIF is not run again.
    @Test
    void attestationOfARetiredLoser_isTakenOverByTheSurvivor() throws Exception {
        var lei = uniqueLei();
        var gleifRow = insertIdentifier(OLD + lei, "Pending");
        var evidence = insertEvidence();
        var original = attestDerived(gleifRow, evidence);
        var intakeRow = insertIdentifier(NEW + lei, "Verified");
        var participant = insertParticipant();
        linkParticipant(participant, gleifRow);
        linkParticipant(participant, intakeRow);

        runRewrite();

        assertThat(liveLinks(participant)).containsExactly(intakeRow);
        assertThat(isDeleted(gleifRow)).isTrue();
        assertThat(liveAttestations(intakeRow, evidence)).isEqualTo(1);
        assertThat(isAttestationLive(original)).isFalse();
    }

    /// The survivor's own copy of that attestation was soft-deleted earlier: the unique key still counts it, so it is
    /// revived rather than left dead while the loser's live one is retired.
    @Test
    void survivorsSoftDeletedCopy_isRevived() throws Exception {
        var lei = uniqueLei();
        var oldRow = insertIdentifier(OLD + lei, "Pending");
        var newRow = insertIdentifier(NEW + lei, "Verified");
        var evidence = insertEvidence();
        attestDerived(oldRow, evidence);
        var survivorsCopy = attestDerived(newRow, evidence);
        softDeleteAttestation(survivorsCopy);
        var participant = insertParticipant();
        linkParticipant(participant, oldRow);
        linkParticipant(participant, newRow);

        runRewrite();

        assertThat(isAttestationLive(survivorsCopy)).isTrue();
        assertThat(liveAttestations(newRow, evidence)).isEqualTo(1);
    }

    /// One old-form row held by two organisations, each with its own Verified new-form row: both survivors keep the
    /// shared row's evidence, not just whichever id sorts first.
    @Test
    void loserSharedByTwoOrganisations_handsItsEvidenceToBothSurvivors() throws Exception {
        var lei = uniqueLei();
        var shared = insertIdentifier(OLD + lei, "Pending");
        var evidence = insertEvidence();
        attestDerived(shared, evidence);
        var participantRow = insertIdentifier(NEW + lei, "Verified");
        var requestRow = insertIdentifier(NEW + lei, "Verified");
        var participant = insertParticipant();
        linkParticipant(participant, shared);
        linkParticipant(participant, participantRow);
        var request = insertRequest(null);
        linkRequest(request, shared);
        linkRequest(request, requestRow);

        runRewrite();

        assertThat(isDeleted(shared)).isTrue();
        assertThat(liveAttestations(participantRow, evidence)).isEqualTo(1);
        assertThat(liveAttestations(requestRow, evidence)).isEqualTo(1);
    }

    /// When the survivor already holds the same evidence's attestation, the loser's copy cannot move; it is retired
    /// with its row, so no live attestation is left naming a deleted identifier.
    @Test
    void attestationTheSurvivorAlreadyHolds_isRetiredWithTheLoser() throws Exception {
        var lei = uniqueLei();
        var oldRow = insertIdentifier(OLD + lei, "Pending");
        var newRow = insertIdentifier(NEW + lei, "Verified");
        var evidence = insertEvidence();
        var leftBehind = attestDerived(oldRow, evidence);
        var kept = attestDerived(newRow, evidence);
        var participant = insertParticipant();
        linkParticipant(participant, oldRow);
        linkParticipant(participant, newRow);

        runRewrite();

        assertThat(isAttestationLive(leftBehind)).isFalse();
        assertThat(identifierOfAttestation(kept)).isEqualTo(newRow);
    }

    /// Two of a holder's links can both lead to a survivor it did not link before; it still ends with one link to it.
    @Test
    void holderLinkingTwoLosers_endsWithOneLinkToTheSurvivor() throws Exception {
        var lei = uniqueLei();
        var oldRow = insertIdentifier(OLD + lei, "Pending");
        var newRow = insertIdentifier(NEW + lei, "Pending");
        var verifiedRow = insertIdentifier(NEW + lei, "Verified");
        var participant = insertParticipant();
        var request = insertRequest(participant);
        linkRequest(request, oldRow);
        linkRequest(request, newRow);
        linkParticipant(participant, verifiedRow);

        runRewrite();

        assertThat(liveRequestLinks(request)).containsExactly(verifiedRow);
        assertThat(liveLinks(participant)).containsExactly(verifiedRow);
    }

    /// Every organization whose admission snapshot may name the old scheme is listed for the Keycloak sync, one whose
    /// old-form link was since removed included; one that never held the old form is not.
    @Test
    void organizationsThatHeldTheOldScheme_areListedForKeycloak() throws Exception {
        var holdsOld = UUID.randomUUID();
        linkParticipant(insertParticipant(holdsOld), insertIdentifier(OLD + uniqueLei()));
        var heldOld = UUID.randomUUID();
        var formerHolder = insertParticipant(heldOld);
        linkParticipant(formerHolder, insertIdentifier(OLD + uniqueLei()));
        unlinkAll(formerHolder);
        var neverOld = UUID.randomUUID();
        linkParticipant(insertParticipant(neverOld), insertIdentifier(NEW + uniqueLei()));

        runRewrite();

        assertThat(isListedForKeycloak(holdsOld)).isTrue();
        assertThat(isListedForKeycloak(heldOld)).isTrue();
        assertThat(isListedForKeycloak(neverOld)).isFalse();
    }

    @Test
    void enricherOutcomesOfAnEnrichmentRun_nameTheNewScheme() throws Exception {
        var runId = UUID.randomUUID();
        var requestId = insertRequest(insertParticipant());
        try (var statement = connection.prepareStatement("""
                insert into enrichment_run (enrichment_run_id, onboarding_request_id, trigger_kind, status,
                                            enricher_outcomes, created_at, is_deleted)
                values (?, ?, 'REVIEW', 'CONFLICT', ?::jsonb, ?, false)
                """)) {
            statement.setObject(1, runId);
            statement.setObject(2, requestId);
            statement.setString(3, "[{\"scheme\":\"urn:bdi:legal-id:lei\"}]");
            statement.setTimestamp(4, Timestamp.from(BASE));
            statement.execute();
        }

        runRewrite();

        try (var statement = connection
                .prepareStatement("select enricher_outcomes::text from enrichment_run where enrichment_run_id = ?")) {
            statement.setObject(1, runId);
            try (var rows = statement.executeQuery()) {
                assertThat(rows.next()).isTrue();
                assertThat(rows.getString(1)).contains("urn:iso6523:0199").doesNotContain("urn:bdi:legal-id:lei");
            }
        }
    }

    @Test
    void rewriteIsIdempotent() throws Exception {
        var lei = uniqueLei();
        var id = insertIdentifier(OLD + lei);

        runRewrite();
        runRewrite();

        assertThat(uriOf(id)).isEqualTo(NEW + lei);
    }

    private void runRewrite() throws IOException, SQLException {
        transaction.runScript(REWRITE_SQL);
    }

    private static String uniqueLei() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 20).toUpperCase();
    }

    private UUID insertIdentifier(String uri) throws SQLException {
        return insertIdentifier(uri, "Verified");
    }

    private UUID insertIdentifier(String uri, String validationStatus) throws SQLException {
        var id = UUID.randomUUID();
        try (var statement = connection.prepareStatement("""
                insert into legal_entity_identifier (legal_entity_identifier_id, identifier_uri, validation_status,
                                                     created_at, is_deleted)
                values (?, ?, ?, ?, false)
                """)) {
            statement.setObject(1, id);
            statement.setString(2, uri);
            statement.setString(3, validationStatus);
            statement.setTimestamp(4, Timestamp.from(BASE));
            statement.execute();
        }
        return id;
    }

    private UUID attestDerived(UUID identifierId) throws SQLException {
        return attestDerived(identifierId, insertEvidence());
    }

    private UUID insertEvidence() throws SQLException {
        var evidenceId = UUID.randomUUID();
        try (var evidence = connection.prepareStatement("""
                insert into evidence (evidence_id, validation_status, created_at, is_deleted, source, type)
                values (?, 'Approved', ?, false, 'Automatic', 'GleifLei')""")) {
            evidence.setObject(1, evidenceId);
            evidence.setTimestamp(2, Timestamp.from(BASE));
            evidence.execute();
        }
        return evidenceId;
    }

    private UUID attestDerived(UUID identifierId, UUID evidenceId) throws SQLException {
        var attestationId = UUID.randomUUID();
        try (var attestation = connection.prepareStatement("""
                insert into attestation (attestation_id, evidence_id, legal_entity_identifier_id,
                                         attestation_type, created_at, is_deleted)
                values (?, ?, ?, 'derived', ?, false)""")) {
            attestation.setObject(1, attestationId);
            attestation.setObject(2, evidenceId);
            attestation.setObject(3, identifierId);
            attestation.setTimestamp(4, Timestamp.from(BASE));
            attestation.execute();
        }
        return attestationId;
    }

    private UUID identifierOfAttestation(UUID attestationId) throws SQLException {
        try (var statement = connection.prepareStatement(
                "select legal_entity_identifier_id from attestation where attestation_id = ? and not is_deleted")) {
            statement.setObject(1, attestationId);
            try (var rows = statement.executeQuery()) {
                assertThat(rows.next()).isTrue();
                return rows.getObject(1, UUID.class);
            }
        }
    }

    private int liveAttestations(UUID identifierId, UUID evidenceId) throws SQLException {
        try (var statement = connection.prepareStatement("""
                select count(*) from attestation
                where legal_entity_identifier_id = ? and evidence_id = ? and not is_deleted
                """)) {
            statement.setObject(1, identifierId);
            statement.setObject(2, evidenceId);
            try (var rows = statement.executeQuery()) {
                assertThat(rows.next()).isTrue();
                return rows.getInt(1);
            }
        }
    }

    private void softDeleteAttestation(UUID attestationId) throws SQLException {
        try (var statement = connection.prepareStatement(
                "update attestation set is_deleted = true where attestation_id = ?")) {
            statement.setObject(1, attestationId);
            statement.execute();
        }
    }

    private boolean isAttestationLive(UUID attestationId) throws SQLException {
        try (var statement = connection
                .prepareStatement("select is_deleted from attestation where attestation_id = ?")) {
            statement.setObject(1, attestationId);
            try (var rows = statement.executeQuery()) {
                assertThat(rows.next()).isTrue();
                return !rows.getBoolean(1);
            }
        }
    }

    private void unlinkAll(UUID participantId) throws SQLException {
        try (var statement = connection.prepareStatement(
                "update participant_legal_entity_identifier set is_deleted = true where participant_id = ?")) {
            statement.setObject(1, participantId);
            statement.execute();
        }
    }

    private boolean isListedForKeycloak(UUID organizationId) throws SQLException {
        try (var statement = connection.prepareStatement(
                "select 1 from lei_scheme_keycloak_pending where keycloak_organization_id = ?")) {
            statement.setObject(1, organizationId);
            try (var rows = statement.executeQuery()) {
                return rows.next();
            }
        }
    }

    private void linkRequest(UUID requestId, UUID identifierId) throws SQLException {
        try (var statement = connection.prepareStatement("""
                insert into onboarding_request_legal_entity_identifier (onboarding_request_legal_entity_identifier_id,
                    onboarding_request_id, legal_entity_identifier_id, created_at, is_deleted)
                values (gen_random_uuid(), ?, ?, ?, false)
                """)) {
            statement.setObject(1, requestId);
            statement.setObject(2, identifierId);
            statement.setTimestamp(3, Timestamp.from(BASE));
            statement.execute();
        }
    }

    private boolean isDeleted(UUID identifierId) throws SQLException {
        try (var statement = connection.prepareStatement(
                "select is_deleted from legal_entity_identifier where legal_entity_identifier_id = ?")) {
            statement.setObject(1, identifierId);
            try (var rows = statement.executeQuery()) {
                assertThat(rows.next()).isTrue();
                return rows.getBoolean(1);
            }
        }
    }

    private List<UUID> liveRequestLinks(UUID requestId) throws SQLException {
        var ids = new ArrayList<UUID>();
        try (var statement = connection.prepareStatement("""
                select legal_entity_identifier_id from onboarding_request_legal_entity_identifier
                where onboarding_request_id = ? and not is_deleted
                """)) {
            statement.setObject(1, requestId);
            try (var rows = statement.executeQuery()) {
                while (rows.next()) {
                    ids.add(rows.getObject(1, UUID.class));
                }
            }
        }
        return ids;
    }

    private UUID insertParticipant() throws SQLException {
        return insertParticipant(null);
    }

    private UUID insertParticipant(@Nullable UUID keycloakOrganizationId) throws SQLException {
        var id = UUID.randomUUID();
        try (var statement = connection.prepareStatement("""
                insert into participant (participant_id, keycloak_organization_id, status, created_at, is_deleted)
                values (?, ?, 'Active', ?, false)
                """)) {
            statement.setObject(1, id);
            if (keycloakOrganizationId == null) {
                statement.setNull(2, Types.OTHER);
            } else {
                statement.setObject(2, keycloakOrganizationId);
            }
            statement.setTimestamp(3, Timestamp.from(BASE));
            statement.execute();
        }
        return id;
    }

    private UUID insertRequest(@Nullable UUID participantId) throws SQLException {
        var id = UUID.randomUUID();
        try (var statement = connection.prepareStatement("""
                insert into onboarding_request (request_id, participant_id, status, created_at, is_deleted)
                values (?, ?, 'Created', ?, false)
                """)) {
            statement.setObject(1, id);
            if (participantId == null) {
                statement.setNull(2, Types.OTHER);
            } else {
                statement.setObject(2, participantId);
            }
            statement.setTimestamp(3, Timestamp.from(BASE));
            statement.execute();
        }
        return id;
    }

    private void linkParticipant(UUID participantId, UUID identifierId) throws SQLException {
        try (var statement = connection.prepareStatement("""
                insert into participant_legal_entity_identifier (participant_legal_entity_identifier_id,
                    participant_id, legal_entity_identifier_id, created_at, is_deleted)
                values (gen_random_uuid(), ?, ?, ?, false)
                """)) {
            statement.setObject(1, participantId);
            statement.setObject(2, identifierId);
            statement.setTimestamp(3, Timestamp.from(BASE));
            statement.execute();
        }
    }

    private String uriOf(UUID identifierId) throws SQLException {
        try (var statement = connection.prepareStatement(
                "select identifier_uri from legal_entity_identifier where legal_entity_identifier_id = ?")) {
            statement.setObject(1, identifierId);
            try (var rows = statement.executeQuery()) {
                assertThat(rows.next()).isTrue();
                return rows.getString(1);
            }
        }
    }

    private List<UUID> liveIdentifierIds(String uri) throws SQLException {
        var ids = new ArrayList<UUID>();
        try (var statement = connection.prepareStatement(
                "select legal_entity_identifier_id from legal_entity_identifier where identifier_uri = ? and not is_deleted")) {
            statement.setString(1, uri);
            try (var rows = statement.executeQuery()) {
                while (rows.next()) {
                    ids.add(rows.getObject(1, UUID.class));
                }
            }
        }
        return ids;
    }

    private List<UUID> liveLinks(UUID participantId) throws SQLException {
        var ids = new ArrayList<UUID>();
        try (var statement = connection.prepareStatement("""
                select legal_entity_identifier_id from participant_legal_entity_identifier
                where participant_id = ? and not is_deleted
                """)) {
            statement.setObject(1, participantId);
            try (var rows = statement.executeQuery()) {
                while (rows.next()) {
                    ids.add(rows.getObject(1, UUID.class));
                }
            }
        }
        return ids;
    }
}
