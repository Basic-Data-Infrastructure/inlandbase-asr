package org.bdinetwork.asr.audit;

import java.util.Map;
import java.util.UUID;

import jakarta.inject.Inject;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;

/// The `audit_record_action_check` constraint admits the `Viewed` action.
@QuarkusTest
@Tag("requires-database")
class AuditRecordActionViewedIT {

    @Inject
    AuditRecorder recorder;

    @Inject
    AuditRecords auditRecords;

    @Test
    @DisplayName("a Viewed audit record persists and reads back")
    void viewedRecord_persists() {
        var key = UUID.randomUUID().toString();

        QuarkusTransaction.requiringNew().run(
                () -> recorder.record("Document", key, Action.Viewed, UUID.randomUUID().toString(),
                        null,
                        Map.of("fileName", "a.pdf")));

        var stored = auditRecords.listForEntity("Document", key);
        assertThat(stored).hasSize(1);
        assertThat(stored.getFirst().action()).isEqualTo(Action.Viewed);
    }
}
