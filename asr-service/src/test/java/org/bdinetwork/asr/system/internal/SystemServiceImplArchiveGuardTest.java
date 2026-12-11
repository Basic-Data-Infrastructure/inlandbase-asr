package org.bdinetwork.asr.system.internal;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.ws.rs.WebApplicationException;

import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.AuditRecorder;
import org.bdinetwork.asr.audit.dto.AuditEntryResp;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.participant.ParticipantService;
import org.bdinetwork.asr.participant.entity.Participant;
import org.bdinetwork.asr.system.FakeSystemProvisioner;
import org.bdinetwork.asr.system.System;
import org.bdinetwork.asr.system.SystemService.Caller;
import org.bdinetwork.asr.system.exceptions.SystemArchivedException;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Pins that [SystemServiceImpl] itself refuses changes to an archived system, so the rule holds whoever calls the
/// seam, not only the REST resource.
class SystemServiceImplArchiveGuardTest {

    private static final Actor ACTOR = new Actor(UUID.randomUUID());
    private static final Caller ADMIN_CALLER = new Caller(ACTOR, true);

    private final RecordingAuditRecords auditRecords = new RecordingAuditRecords();
    private final System archived = archivedSystem("Logiflow ERP");

    @Test
    @DisplayName("update archived system: refused, name kept")
    void update_archivedSystem_isRefusedAndLeavesTheNameUnchanged() {
        var service = service();

        assertThatThrownBy(() -> service.update(archived.id, "Renamed After Archive", null, ADMIN_CALLER))
                .isInstanceOf(SystemArchivedException.class);

        assertThat(archived.name).isEqualTo("Logiflow ERP");
    }

    @Test
    @DisplayName("suspend archived system: refused")
    void suspend_archivedSystem_isRefused() {
        assertThatThrownBy(() -> service().suspend(archived.id, ADMIN_CALLER, "test"))
                .isInstanceOf(SystemArchivedException.class);
    }

    @Test
    @DisplayName("cascade suspend archived system: refused")
    void suspendCascadedFrom_archivedSystem_isRefused() {
        assertThatThrownBy(() -> service().suspendCascadedFrom(archived.id, ACTOR, archived.participant.id))
                .isInstanceOf(SystemArchivedException.class);
    }

    @Test
    @DisplayName("cascade suspend system whose client was removed outside ASR: refused")
    void suspendCascadedFrom_clientRemovedOutsideAsr_isRefused() {
        var orphaned = archivedSystem("Orphaned");
        auditRecords.entries = List.of();

        assertThatThrownBy(() -> service(orphaned, new FakeSystemProvisioner())
                .suspendCascadedFrom(orphaned.id, ACTOR, orphaned.participant.id))
                .isInstanceOf(SystemArchivedException.class);
    }

    @Test
    @DisplayName("unsuspend archived system: refused")
    void unsuspend_archivedSystem_isRefused() {
        assertThatThrownBy(() -> service().unsuspend(archived.id, ADMIN_CALLER, "test"))
                .isInstanceOf(SystemArchivedException.class);
    }

    @Test
    @DisplayName("archive an archived system: refused, no new record, no Keycloak call")
    void archive_archivedSystem_isRefused() {
        var recorded = new ArrayList<Action>();
        var provisioner = new FakeSystemProvisioner();
        var service = new SystemServiceImpl(new SingleSystemRepository(archived), new OwnerLookup(archived.participant),
                provisioner, recorderInto(recorded), auditRecords, ids -> Map.of());
        var clientId = provisioner.createClient(archived.id, "Logiflow ERP");
        archived.keycloakClientId = clientId;

        assertThatThrownBy(() -> service.archive(archived.id, ADMIN_CALLER, "again"))
                .isInstanceOf(SystemArchivedException.class);

        assertThat(recorded).isEmpty();
        assertThat(provisioner.hasClient(clientId)).isTrue();
    }

    @Test
    @DisplayName("archive a system whose client is gone but has no archive record: writes one Deleted record")
    void archive_clientGoneWithoutArchiveRecord_writesOneDeletedRecord() {
        var orphaned = archivedSystem("Orphaned");
        auditRecords.entries = List.of();
        var recorded = new ArrayList<Action>();
        var service = new SystemServiceImpl(new SingleSystemRepository(orphaned), new OwnerLookup(orphaned.participant),
                new FakeSystemProvisioner(), recorderInto(recorded), auditRecords, ids -> Map.of());

        service.archive(orphaned.id, ADMIN_CALLER, "repair");

        assertThat(recorded).containsExactly(Action.Deleted);
    }

    @Test
    @DisplayName("archive when Keycloak answers 404 on the delete: the record stays and no error surfaces")
    void archive_keycloakAnswers404_writesOneDeletedRecordAndReturns() {
        var orphaned = archivedSystem("Orphaned");
        auditRecords.entries = List.of();
        var recorded = new ArrayList<Action>();
        var gone = new FakeSystemProvisioner() {
            @Override
            public void deleteClient(UUID keycloakClientId) {
                throw new WebApplicationException("Client not found", 404);
            }
        };
        var service = new SystemServiceImpl(new SingleSystemRepository(orphaned), new OwnerLookup(orphaned.participant),
                gone, recorderInto(recorded), auditRecords, ids -> Map.of());

        assertThatCode(() -> service.archive(orphaned.id, ADMIN_CALLER, "repair")).doesNotThrowAnyException();

        assertThat(recorded).containsExactly(Action.Deleted);
    }

    /// The column allows NULL although the entity says otherwise, and states() already reads such a row as having no
    /// client; archive must agree rather than fail on it.
    @Test
    @DisplayName("archive a system that never got a Keycloak client: writes one Deleted record, asks Keycloak nothing")
    @SuppressWarnings("NullAway") // builds the legacy row with no client id that the database column permits
    void archive_neverProvisioned_writesOneDeletedRecordWithoutAKeycloakCall() {
        var unprovisioned = archivedSystem("Never provisioned");
        unprovisioned.keycloakClientId = null;
        auditRecords.entries = List.of();
        var recorded = new ArrayList<Action>();
        var untouchable = new FakeSystemProvisioner() {
            @Override
            public void deleteClient(UUID keycloakClientId) {
                throw new AssertionError("a system without a Keycloak client has nothing to delete there");
            }
        };
        var service = new SystemServiceImpl(new SingleSystemRepository(unprovisioned),
                new OwnerLookup(unprovisioned.participant), untouchable, recorderInto(recorded), auditRecords,
                ids -> Map.of());

        assertThatCode(() -> service.archive(unprovisioned.id, ADMIN_CALLER, "repair")).doesNotThrowAnyException();

        assertThat(recorded).containsExactly(Action.Deleted);
    }

    private static AuditRecorder recorderInto(List<Action> recorded) {
        return (entityType, entityKey, action, actor, reason, payload) -> recorded.add(action);
    }

    /// The participant lock is taken before the archive check, so the participant service is reached; nothing after the
    /// refusal is.
    @SuppressWarnings("NullAway") // the guard refuses before the provisioner or recorder is reached
    private SystemServiceImpl service() {
        return new SystemServiceImpl(new SingleSystemRepository(archived), new OwnerLookup(archived.participant), null,
                null, auditRecords, ids -> Map.of());
    }

    /// A service over a system with no archive record; the guard reads its client from `provisioner`.
    @SuppressWarnings("NullAway") // the guard refuses before the recorder is reached
    private SystemServiceImpl service(System system, FakeSystemProvisioner provisioner) {
        return new SystemServiceImpl(new SingleSystemRepository(system), new OwnerLookup(system.participant),
                provisioner, null, auditRecords, ids -> Map.of());
    }

    /// Answers the participant lock with the system's owner; the guard under test needs nothing else from it.
    private record OwnerLookup(Participant owner) implements ParticipantService {
        @Override
        public Participant requireParticipant(UUID participantId) {
            return owner;
        }

        @Override
        public Participant requireParticipantForUpdate(UUID participantId) {
            return owner;
        }

        @Override
        public boolean isIdentifierHeld(IdentifierUri identifierUri) {
            throw new UnsupportedOperationException();
        }

        @Override
        public boolean isIdentifierHeldByOtherThan(IdentifierUri identifierUri, @Nullable UUID excludedParticipantId) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void suspend(UUID participantId, Actor actor, String reason) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void reactivate(UUID participantId, Actor actor, String reason, String motivation) {
            throw new UnsupportedOperationException();
        }
    }

    private System archivedSystem(String name) {
        var participant = new Participant();
        participant.id = UUID.randomUUID();
        var system = new System();
        system.id = UUID.randomUUID();
        system.participant = participant;
        system.name = name;
        system.keycloakClientId = UUID.randomUUID();
        auditRecords.entries = List
                .of(new AuditEntryResp(UUID.randomUUID(), "System", system.id.toString(), Action.Deleted,
                        null, null, null, null, Instant.parse("2026-07-20T09:00:00Z")));
        return system;
    }
}
