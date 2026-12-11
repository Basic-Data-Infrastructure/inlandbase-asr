package org.bdinetwork.asr.system.internal;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.ws.rs.NotFoundException;

import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.AuditRecorder;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.participant.ParticipantService;
import org.bdinetwork.asr.participant.entity.Participant;
import org.bdinetwork.asr.system.FakeSystemProvisioner;
import org.bdinetwork.asr.system.System;
import org.bdinetwork.asr.system.SystemService.Caller;
import org.bdinetwork.asr.system.exceptions.MemberOfSuspendedParticipantException;
import org.bdinetwork.asr.system.exceptions.ParticipantSuspendedException;
import org.bdinetwork.asr.system.exceptions.SystemArchivedException;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Pins that [SystemServiceImpl] itself refuses to create or unsuspend a System of a Suspended participant, for an
/// association admin as much as for a member, before anything is written (TDR-CORE-0063).
class SystemServiceImplParticipantSuspendedGuardTest {

    private static final Actor ACTOR = new Actor(UUID.randomUUID());
    private static final Caller ADMIN_CALLER = new Caller(ACTOR, true);
    private static final Caller MEMBER_CALLER = new Caller(ACTOR, false);

    private final RecordingAuditRecords auditRecords = new RecordingAuditRecords();
    private final List<Action> recorded = new ArrayList<>();
    private final List<System> persisted = new ArrayList<>();
    private final List<UUID> createdClients = new ArrayList<>();
    private final FakeSystemProvisioner provisioner = new FakeSystemProvisioner() {
        @Override
        public UUID createClient(UUID systemId, String name) {
            UUID id = super.createClient(systemId, name);
            createdClients.add(id);
            return id;
        }
    };

    @Test
    @DisplayName("create on a suspended participant: refused before any row, audit record or client")
    void create_onSuspendedParticipant_isRefused() {
        var participant = participant(Participant.Status.Suspended);

        assertThatThrownBy(() -> service(participant, null).create(participant.id, "New", null, ADMIN_CALLER))
                .isInstanceOf(ParticipantSuspendedException.class);

        assertThat(persisted).isEmpty();
        assertThat(recorded).isEmpty();
        assertThat(createdClients).isEmpty();
    }

    @Test
    @DisplayName("create on an active participant: registered with a client")
    void create_onActiveParticipant_registers() {
        var participant = participant(Participant.Status.Active);

        var created = service(participant, null).create(participant.id, "New", null, ADMIN_CALLER);

        assertThat(persisted).containsExactly(created);
        assertThat(recorded).containsExactly(Action.Added);
        assertThat(created.keycloakClientId).isNotNull();
    }

    @Test
    @DisplayName("create: the requested participant's status decides, not another participant's")
    void create_guardsTheRequestedParticipant() {
        var suspended = participant(Participant.Status.Suspended);
        var active = participant(Participant.Status.Active);
        var service = service(List.of(suspended, active), null);

        assertThatThrownBy(() -> service.create(suspended.id, "New", null, ADMIN_CALLER))
                .isInstanceOf(ParticipantSuspendedException.class);
        var created = service.create(active.id, "New", null, ADMIN_CALLER);

        assertThat(created.participant).isSameAs(active);
        assertThat(persisted).containsExactly(created);
    }

    @Test
    @DisplayName("unsuspend by an admin on a suspended participant's system: refused as 409, client stays disabled")
    void unsuspend_adminOnSuspendedParticipant_isRefusedAsParticipantSuspended() {
        var participant = participant(Participant.Status.Suspended);
        var system = suspendedSystem(participant);

        assertThatThrownBy(() -> service(participant, system).unsuspend(system.id, ADMIN_CALLER, "back"))
                .isInstanceOf(ParticipantSuspendedException.class);

        assertThat(recorded).isEmpty();
        assertThat(clientEnabled(system)).isFalse();
    }

    @Test
    @DisplayName("unsuspend by a member on a suspended participant's system: refused as 403, client stays disabled")
    void unsuspend_memberOnSuspendedParticipant_isRefusedAsMember() {
        var participant = participant(Participant.Status.Suspended);
        var system = suspendedSystem(participant);

        assertThatThrownBy(() -> service(participant, system).unsuspend(system.id, MEMBER_CALLER, "back"))
                .isInstanceOf(MemberOfSuspendedParticipantException.class)
                .extracting(e -> ((MemberOfSuspendedParticipantException) e).getStatus()).isEqualTo(403);

        assertThat(recorded).isEmpty();
        assertThat(clientEnabled(system)).isFalse();
    }

    @Test
    @DisplayName("create by a member on a suspended participant: refused as 403 before any row or client")
    void create_memberOnSuspendedParticipant_isRefusedAsMember() {
        var participant = participant(Participant.Status.Suspended);

        assertThatThrownBy(() -> service(participant, null).create(participant.id, "New", null, MEMBER_CALLER))
                .isInstanceOf(MemberOfSuspendedParticipantException.class);

        assertThat(persisted).isEmpty();
        assertThat(recorded).isEmpty();
        assertThat(createdClients).isEmpty();
    }

    @Test
    @DisplayName("update, suspend and archive by a member on a suspended participant: refused as 403, nothing written")
    void updateSuspendArchive_memberOnSuspendedParticipant_areRefusedAsMember() {
        var participant = participant(Participant.Status.Suspended);
        var system = suspendedSystem(participant);
        var service = service(participant, system);

        assertThatThrownBy(() -> service.update(system.id, "Renamed", null, MEMBER_CALLER))
                .isInstanceOf(MemberOfSuspendedParticipantException.class);
        assertThatThrownBy(() -> service.suspend(system.id, MEMBER_CALLER, "mine"))
                .isInstanceOf(MemberOfSuspendedParticipantException.class);
        assertThatThrownBy(() -> service.archive(system.id, MEMBER_CALLER, "retired"))
                .isInstanceOf(MemberOfSuspendedParticipantException.class);

        assertThat(recorded).isEmpty();
        assertThat(system.name).isEqualTo("Logiflow ERP");
        assertThat(provisioner.hasClient(system.keycloakClientId)).isTrue();
    }

    @Test
    @DisplayName("update, suspend and archive by an admin on a suspended participant: still allowed")
    void updateSuspendArchive_adminOnSuspendedParticipant_stillRun() {
        var participant = participant(Participant.Status.Suspended);
        var system = suspendedSystem(participant);
        var service = service(participant, system);

        service.update(system.id, "Renamed", null, ADMIN_CALLER);
        service.suspend(system.id, ADMIN_CALLER, "hold");
        service.archive(system.id, ADMIN_CALLER, "retired");

        assertThat(recorded).containsExactly(Action.Modified, Action.Suspended, Action.Deleted);
    }

    @Test
    @DisplayName("unsuspend an archived system of a suspended participant: reported as archived, not as suspended")
    void unsuspend_archivedSystemOfSuspendedParticipant_isReportedAsArchived() {
        var participant = participant(Participant.Status.Suspended);
        var system = suspendedSystem(participant);
        provisioner.deleteClient(system.keycloakClientId);

        assertThatThrownBy(() -> service(participant, system).unsuspend(system.id, ADMIN_CALLER, "back"))
                .as("archive is terminal, so reactivating the participant first would not help")
                .isInstanceOf(SystemArchivedException.class);
        assertThat(recorded).isEmpty();
    }

    @Test
    @DisplayName("unsuspend on an active participant's system: lifted")
    void unsuspend_onActiveParticipant_lifts() {
        var participant = participant(Participant.Status.Active);
        var system = suspendedSystem(participant);

        service(participant, system).unsuspend(system.id, ADMIN_CALLER, "back");

        assertThat(recorded).containsExactly(Action.Unsuspended);
        assertThat(clientEnabled(system)).isTrue();
    }

    private boolean clientEnabled(System system) {
        return Boolean.TRUE
                .equals(provisioner.enabledFlags(List.of(system.keycloakClientId)).get(system.keycloakClientId));
    }

    private SystemServiceImpl service(Participant participant, @Nullable System system) {
        return service(List.of(participant), system);
    }

    private SystemServiceImpl service(List<Participant> participants, @Nullable System system) {
        AuditRecorder recorder = (type, key, action, actor, reason, payload) -> recorded.add(action);
        return new SystemServiceImpl(new SingleSystemRepository(system, persisted),
                new StubParticipantService(participants),
                provisioner, recorder, auditRecords, ids -> Map.of());
    }

    private static Participant participant(Participant.Status status) {
        var participant = new Participant();
        participant.id = UUID.randomUUID();
        participant.status = status;
        return participant;
    }

    private System suspendedSystem(Participant participant) {
        var created = new System();
        created.id = UUID.randomUUID();
        created.participant = participant;
        created.name = "Logiflow ERP";
        created.keycloakClientId = provisioner.createClient(created.id, created.name);
        provisioner.suspend(created.keycloakClientId);
        return created;
    }

    /// Serves the given participants by id, without a database. An unknown id throws [NotFoundException], as the real
    /// service does; every other operation is unsupported.
    private record StubParticipantService(List<Participant> participants) implements ParticipantService {
        @Override
        public Participant requireParticipant(UUID participantId) {
            return participants.stream()
                    .filter(p -> p.id.equals(participantId))
                    .findFirst()
                    .orElseThrow(NotFoundException::new);
        }

        @Override
        public Participant requireParticipantForUpdate(UUID participantId) {
            return requireParticipant(participantId);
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
}
