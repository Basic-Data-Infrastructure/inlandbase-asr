package org.bdinetwork.asr.audit;

import java.io.IOException;
import java.sql.Connection;
import java.sql.SQLException;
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

/// Re-runs the exact SQL file the `audit_record.reason` changeset includes against raw rows, since a booted test
/// database has already migrated past the changeset and holds no row the backfill could still fill. The backfill copies
/// the reasons earlier writers kept in the payload onto the record, and never touches a payload (TDR-CORE-0080).
@QuarkusTest
@Tag("requires-database")
class AuditRecordReasonBackfillIT {

    private static final String BACKFILL_SQL = "/db/changelog/sql/018-backfill-audit-record-reason.sql";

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
    void payloadReason_isCopiedOntoTheRecord_andThePayloadIsLeftAsItWas() throws Exception {
        var id = insertRecord("Participant", "Suspended", """
                {"reason": "Unpaid membership fee"}""", null);

        runBackfill();

        assertThat(reason(id)).isEqualTo("Unpaid membership fee");
        assertThat(payload(id)).isEqualTo("{\"reason\": \"Unpaid membership fee\"}");
    }

    /// An onboarding status change kept its reason as `note`: the reject or send-back note, the approve reason, or the
    /// flag reason.
    @Test
    void onboardingRequestNote_isCopiedAsTheReason() throws Exception {
        var id = insertRecord("OnboardingRequest", "Modified", """
                {"from": "Submitted", "to": "Rejected", "note": "Chamber of Commerce number does not exist"}""",
                null);

        runBackfill();

        assertThat(reason(id)).isEqualTo("Chamber of Commerce number does not exist");
    }

    @Test
    void noteOnAnyOtherEntityType_isNotTakenForAReason() throws Exception {
        var id = insertRecord("Document", "Modified", """
                {"note": "scanned twice"}""", null);

        runBackfill();

        assertThat(reason(id)).isNull();
    }

    @Test
    void recordsWithoutAPayloadReason_stayWithoutOne() throws Exception {
        var noPayload = insertRecord("System", "Suspended", null, null);
        var nullReason = insertRecord("OnboardingDecisionAnswer", "Modified", """
                {"decisionId": "identity", "reason": null}""", null);
        var notAnObject = insertRecord("System", "Modified", "\"renamed\"", null);

        runBackfill();

        assertThat(reason(noPayload)).isNull();
        assertThat(reason(nullReason)).isNull();
        assertThat(reason(notAnObject)).isNull();
    }

    /// The `reason is null` guard is what makes the backfill safe to re-run: a stored reason is never replaced.
    @Test
    void recordAlreadyCarryingAReason_keepsIt() throws Exception {
        var id = insertRecord("System", "Suspended", """
                {"reason": "from the payload"}""", "on the record");

        runBackfill();

        assertThat(reason(id)).isEqualTo("on the record");
    }

    private void runBackfill() throws IOException, SQLException {
        transaction.runScript(BACKFILL_SQL);
    }

    private UUID insertRecord(String entityType, String action, @Nullable String payload, @Nullable String reason)
            throws SQLException {
        var id = UUID.randomUUID();
        try (var statement = connection.prepareStatement("""
                insert into audit_record (audit_record_id, entity_type, entity_key, action, created_at, payload, reason)
                values (?, ?, ?, ?, now(), cast(? as jsonb), ?)
                """)) {
            statement.setObject(1, id);
            statement.setString(2, entityType);
            statement.setString(3, UUID.randomUUID().toString());
            statement.setString(4, action);
            statement.setString(5, payload);
            statement.setString(6, reason);
            statement.execute();
        }
        return id;
    }

    private @Nullable String reason(UUID id) throws SQLException {
        return column("reason", id);
    }

    private @Nullable String payload(UUID id) throws SQLException {
        return column("payload::text", id);
    }

    private @Nullable String column(String expression, UUID id) throws SQLException {
        try (var statement = connection
                .prepareStatement("select " + expression + " from audit_record where audit_record_id = ?")) {
            statement.setObject(1, id);
            try (var rows = statement.executeQuery()) {
                assertThat(rows.next()).isTrue();
                return rows.getString(1);
            }
        }
    }
}
