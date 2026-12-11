package org.bdinetwork.asr.participant;

import java.io.IOException;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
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

/// Re-runs the exact SQL file the legal-entity country changeset includes against raw rows, since a booted test
/// database has already migrated past the changeset and holds no row the backfill could still fill.
@QuarkusTest
@Tag("requires-database")
class LegalEntityCountryBackfillIT {

    private static final String BACKFILL_SQL = "/db/changelog/sql/023-backfill-legal-entity-country.sql";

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
    void approvedRequestWithOnlyAnIntakeCountry_givesTheLegalEntityThatCountry() throws Exception {
        var participantId = insertParticipant();
        var legalEntityId = insertLegalEntity(participantId, null);
        insertRequest(participantId, "Approved", null, "NL", false);

        runBackfill();

        assertThat(countryOf(legalEntityId)).isEqualTo("NL");
    }

    @Test
    void approvedRequestWithBothCountries_theAddressCountryWins() throws Exception {
        var participantId = insertParticipant();
        var legalEntityId = insertLegalEntity(participantId, null);
        insertRequest(participantId, "Approved", "BE", "NL", false);

        runBackfill();

        assertThat(countryOf(legalEntityId)).isEqualTo("BE");
    }

    @Test
    void participantWithoutAnySource_staysNull() throws Exception {
        var withoutRequest = insertLegalEntity(insertParticipant(), null);
        var requestWithoutCountry = insertParticipant();
        var withoutCountry = insertLegalEntity(requestWithoutCountry, null);
        insertRequest(requestWithoutCountry, "Approved", null, null, false);

        runBackfill();

        assertThat(countryOf(withoutRequest)).isNull();
        assertThat(countryOf(withoutCountry)).isNull();
    }

    @Test
    void requestsInAnotherStatus_andDeletedApprovedRequests_areIgnored() throws Exception {
        var participantId = insertParticipant();
        var legalEntityId = insertLegalEntity(participantId, null);
        insertRequest(participantId, "Declined", "DE", "DE", false);
        insertRequest(participantId, "Approved", "FR", "FR", true);

        runBackfill();

        assertThat(countryOf(legalEntityId)).isNull();
    }

    /// The `country_code is null` guard is what makes the backfill safe to re-run: a stored value is never replaced.
    @Test
    void legalEntityAlreadyCarryingACountry_keepsIt() throws Exception {
        var participantId = insertParticipant();
        var legalEntityId = insertLegalEntity(participantId, "DE");
        insertRequest(participantId, "Approved", "BE", "NL", false);

        runBackfill();

        assertThat(countryOf(legalEntityId)).isEqualTo("DE");
    }

    private void runBackfill() throws IOException, SQLException {
        transaction.runScript(BACKFILL_SQL);
    }

    private UUID insertParticipant() throws SQLException {
        var participantId = UUID.randomUUID();
        try (var statement = connection.prepareStatement("""
                insert into participant (participant_id, status, created_at, is_deleted)
                values (?, 'Active', ?, false)
                """)) {
            statement.setObject(1, participantId);
            statement.setTimestamp(2, Timestamp.from(BASE));
            statement.execute();
        }
        return participantId;
    }

    private UUID insertLegalEntity(UUID participantId, @Nullable String countryCode) throws SQLException {
        var legalEntityId = UUID.randomUUID();
        try (var statement = connection.prepareStatement(
                """
                        insert into legal_entity (legal_entity_id, participant_id, country_code, verified, created_at, is_deleted)
                        values (?, ?, ?, false, ?, false)
                        """)) {
            statement.setObject(1, legalEntityId);
            statement.setObject(2, participantId);
            statement.setString(3, countryCode);
            statement.setTimestamp(4, Timestamp.from(BASE));
            statement.execute();
        }
        return legalEntityId;
    }

    private void insertRequest(
            UUID participantId,
            String status,
            @Nullable String countryCode,
            @Nullable String intakeCountry,
            boolean deleted) throws SQLException {
        try (var statement = connection.prepareStatement("""
                insert into onboarding_request (request_id, participant_id, status, country_code, intake_country,
                                                created_at, is_deleted)
                values (gen_random_uuid(), ?, ?, ?, ?, ?, ?)
                """)) {
            statement.setObject(1, participantId);
            statement.setString(2, status);
            statement.setString(3, countryCode);
            statement.setString(4, intakeCountry);
            statement.setTimestamp(5, Timestamp.from(BASE));
            statement.setBoolean(6, deleted);
            statement.execute();
        }
    }

    private @Nullable String countryOf(UUID legalEntityId) throws SQLException {
        try (var statement = connection
                .prepareStatement("select country_code from legal_entity where legal_entity_id = ?")) {
            statement.setObject(1, legalEntityId);
            try (var rows = statement.executeQuery()) {
                assertThat(rows.next()).isTrue();
                return rows.getString(1);
            }
        }
    }
}
