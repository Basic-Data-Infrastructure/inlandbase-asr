package org.bdinetwork.asr.participant;

import java.io.IOException;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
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

/// Re-runs the exact SQL file the `admitted_at` changeset includes against raw rows, since a booted test database has
/// already migrated past the changeset and holds no row the backfill could still fill.
@QuarkusTest
@Tag("requires-database")
class ParticipantAdmittedAtBackfillIT {

    private static final String BACKFILL_SQL = "/db/changelog/sql/015-backfill-participant-admitted-at.sql";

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
    void approvedRequest_itsReviewTimeWinsOverCreatedAt() throws Exception {
        var participantId = insertParticipant(BASE);
        var approvedAt = BASE.minus(1, ChronoUnit.HOURS);
        insertRequest(participantId, "Approved", approvedAt, false);

        runBackfill();

        assertThat(admittedAt(participantId)).isEqualTo(approvedAt);
    }

    @Test
    void severalApprovedRequests_theEarliestReviewTimeWins() throws Exception {
        var participantId = insertParticipant(BASE);
        var earliest = BASE.minus(3, ChronoUnit.DAYS);
        insertRequest(participantId, "Approved", BASE.minus(1, ChronoUnit.DAYS), false);
        insertRequest(participantId, "Approved", earliest, false);

        runBackfill();

        assertThat(admittedAt(participantId)).isEqualTo(earliest);
    }

    @Test
    void requestsInAnotherStatus_andDeletedApprovedRequests_areIgnored() throws Exception {
        var participantId = insertParticipant(BASE);
        insertRequest(participantId, "Declined", BASE.minus(5, ChronoUnit.DAYS), false);
        insertRequest(participantId, "Approved", BASE.minus(4, ChronoUnit.DAYS), true);
        var counted = BASE.minus(2, ChronoUnit.DAYS);
        insertRequest(participantId, "Approved", counted, false);

        runBackfill();

        assertThat(admittedAt(participantId)).isEqualTo(counted);
    }

    @Test
    void approvedRequestWithoutReviewTime_fallsBackToCreatedAt() throws Exception {
        var participantId = insertParticipant(BASE);
        insertRequest(participantId, "Approved", null, false);

        runBackfill();

        assertThat(admittedAt(participantId)).isEqualTo(BASE);
    }

    @Test
    void participantWithoutAnyRequest_fallsBackToCreatedAt() throws Exception {
        var participantId = insertParticipant(BASE);

        runBackfill();

        assertThat(admittedAt(participantId)).isEqualTo(BASE);
    }

    /// The `admitted_at is null` guard is what makes the backfill safe to re-run: a stored value is never replaced.
    @Test
    void participantAlreadyCarryingAnAdmissionTime_keepsIt() throws Exception {
        var participantId = insertParticipant(BASE);
        var stored = BASE.plus(7, ChronoUnit.DAYS);
        stampAdmittedAt(participantId, stored);
        insertRequest(participantId, "Approved", BASE.minus(1, ChronoUnit.DAYS), false);

        runBackfill();

        assertThat(admittedAt(participantId)).isEqualTo(stored);
    }

    private void runBackfill() throws IOException, SQLException {
        transaction.runScript(BACKFILL_SQL);
    }

    private UUID insertParticipant(Instant createdAt) throws SQLException {
        var participantId = UUID.randomUUID();
        try (var statement = connection.prepareStatement("""
                insert into participant (participant_id, status, created_at, is_deleted)
                values (?, 'Active', ?, false)
                """)) {
            statement.setObject(1, participantId);
            statement.setTimestamp(2, Timestamp.from(createdAt));
            statement.execute();
        }
        return participantId;
    }

    private void insertRequest(UUID participantId, String status, @Nullable Instant reviewedAt, boolean deleted)
            throws SQLException {
        try (var statement = connection.prepareStatement("""
                insert into onboarding_request (request_id, participant_id, status, reviewed_at, created_at, is_deleted)
                values (gen_random_uuid(), ?, ?, ?, ?, ?)
                """)) {
            statement.setObject(1, participantId);
            statement.setString(2, status);
            statement.setTimestamp(3, reviewedAt == null ? null : Timestamp.from(reviewedAt));
            statement.setTimestamp(4, Timestamp.from(BASE.minus(30, ChronoUnit.DAYS)));
            statement.setBoolean(5, deleted);
            statement.execute();
        }
    }

    private void stampAdmittedAt(UUID participantId, Instant admittedAt) throws SQLException {
        try (var statement = connection
                .prepareStatement("update participant set admitted_at = ? where participant_id = ?")) {
            statement.setTimestamp(1, Timestamp.from(admittedAt));
            statement.setObject(2, participantId);
            statement.execute();
        }
    }

    private @Nullable Instant admittedAt(UUID participantId) throws SQLException {
        try (var statement = connection
                .prepareStatement("select admitted_at from participant where participant_id = ?")) {
            statement.setObject(1, participantId);
            try (var rows = statement.executeQuery()) {
                assertThat(rows.next()).isTrue();
                var value = rows.getTimestamp(1);
                return value == null ? null : value.toInstant();
            }
        }
    }
}
