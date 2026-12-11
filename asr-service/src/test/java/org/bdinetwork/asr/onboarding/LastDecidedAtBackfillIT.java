package org.bdinetwork.asr.onboarding;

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

/// Re-runs the exact SQL file the `last_decided_at` changeset includes against raw rows, since a booted test database
/// has already migrated past the changeset and holds no row the backfill could still fill.
@QuarkusTest
@Tag("requires-database")
class LastDecidedAtBackfillIT {

    private static final String BACKFILL_SQL = "/db/changelog/sql/002-backfill-last-decided-at.sql";

    private static final Instant BASE = Instant.parse("2025-01-10T09:00:00Z");

    /// `Instance<DataSource>` for the same reason as in [OnboardingStatusMigrationIT]: the no-docker profile
    /// deactivates the datasource bean.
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
    void resubmittedRequest_backfillsToTheSendBackTime_notTheResubmitTime() throws Exception {
        var sentBackAt = BASE.plus(1, ChronoUnit.HOURS);
        var requestId = insertRequest("NeedsReview", BASE.plus(3, ChronoUnit.HOURS));
        audit(requestId, "Created", "NeedsReview", BASE);
        audit(requestId, "NeedsReview", "SentBack", sentBackAt);
        audit(requestId, "SentBack", "NeedsReview", BASE.plus(3, ChronoUnit.HOURS));

        runBackfill();

        assertThat(lastDecidedAt(requestId)).isEqualTo(sentBackAt);
    }

    @Test
    void laterFlagMarker_doesNotMoveTheBackfilledDecisionTime() throws Exception {
        var declinedAt = BASE.plus(2, ChronoUnit.HOURS);
        var requestId = insertRequest("Declined", declinedAt);
        audit(requestId, "NeedsReview", "Declined", declinedAt);
        auditMarker(requestId, "Declined", "flagged", BASE.plus(4, ChronoUnit.HOURS));

        runBackfill();

        assertThat(lastDecidedAt(requestId)).isEqualTo(declinedAt);
    }

    @Test
    void latestDecisionWins_whenSeveralWereMade() throws Exception {
        var requestId = insertRequest("Archived", BASE.plus(5, ChronoUnit.HOURS));
        audit(requestId, "NeedsReview", "Declined", BASE.plus(2, ChronoUnit.HOURS));
        audit(requestId, "Declined", "Archived", BASE.plus(5, ChronoUnit.HOURS));

        runBackfill();

        assertThat(lastDecidedAt(requestId)).isEqualTo(BASE.plus(5, ChronoUnit.HOURS));
    }

    @Test
    void decidedStatusWithoutAuditRow_fallsBackToReviewedAt() throws Exception {
        var reviewedAt = BASE.plus(2, ChronoUnit.HOURS);
        var requestId = insertRequest("Approved", reviewedAt);

        runBackfill();

        assertThat(lastDecidedAt(requestId)).isEqualTo(reviewedAt);
    }

    @Test
    void undecidedStatusWithoutAuditRow_staysNull() throws Exception {
        var requestId = insertRequest("NeedsReview", BASE.plus(2, ChronoUnit.HOURS));

        runBackfill();

        assertThat(lastDecidedAt(requestId)).isNull();
    }

    private void runBackfill() throws IOException, SQLException {
        transaction.runScript(BACKFILL_SQL);
    }

    private UUID insertRequest(String status, Instant reviewedAt) throws SQLException {
        var requestId = UUID.randomUUID();
        try (var statement = connection.prepareStatement("""
                insert into onboarding_request
                    (request_id, applicant_email, applicant_name, legal_name, intake_country, status,
                     reviewed_at, created_at, is_deleted)
                values (?, 'backfill@example.com', 'Probe', 'Backfill B.V.', 'NL', ?, ?, ?, false)
                """)) {
            statement.setObject(1, requestId);
            statement.setString(2, status);
            statement.setTimestamp(3, Timestamp.from(reviewedAt));
            statement.setTimestamp(4, Timestamp.from(BASE));
            statement.execute();
        }
        return requestId;
    }

    private void audit(UUID requestId, String from, String to, Instant at) throws SQLException {
        try (var statement = connection.prepareStatement("""
                insert into audit_record
                    (audit_record_id, entity_type, entity_key, action, created_at, payload)
                values (gen_random_uuid(), 'OnboardingRequest', ?, 'Modified', ?,
                        jsonb_build_object('from', ?::text, 'to', ?::text))
                """)) {
            statement.setString(1, requestId.toString());
            statement.setTimestamp(2, Timestamp.from(at));
            statement.setString(3, from);
            statement.setString(4, to);
            statement.execute();
        }
    }

    private void auditMarker(UUID requestId, String status, String marker, Instant at) throws SQLException {
        try (var statement = connection.prepareStatement("""
                insert into audit_record
                    (audit_record_id, entity_type, entity_key, action, created_at, payload)
                values (gen_random_uuid(), 'OnboardingRequest', ?, 'Modified', ?,
                        jsonb_build_object('from', ?::text, 'to', ?::text, 'marker', ?::text))
                """)) {
            statement.setString(1, requestId.toString());
            statement.setTimestamp(2, Timestamp.from(at));
            statement.setString(3, status);
            statement.setString(4, status);
            statement.setString(5, marker);
            statement.execute();
        }
    }

    private @Nullable Instant lastDecidedAt(UUID requestId) throws SQLException {
        try (var statement = connection
                .prepareStatement("select last_decided_at from onboarding_request where request_id = ?")) {
            statement.setObject(1, requestId);
            try (var rows = statement.executeQuery()) {
                assertThat(rows.next()).isTrue();
                var value = rows.getTimestamp(1);
                return value == null ? null : value.toInstant();
            }
        }
    }
}
