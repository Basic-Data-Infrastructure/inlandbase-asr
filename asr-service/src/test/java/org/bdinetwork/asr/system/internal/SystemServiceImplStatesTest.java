package org.bdinetwork.asr.system.internal;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.dto.AuditEntryResp;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.participant.entity.Participant;
import org.bdinetwork.asr.system.System;
import org.bdinetwork.asr.system.SystemProvisioner;
import org.bdinetwork.asr.system.SystemState;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.node.JsonNodeFactory;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins how [SystemServiceImpl#states] turns one archive-record query and one bulk Keycloak read into a state
/// per system.
class SystemServiceImplStatesTest {

    private final RecordingAuditRecords auditRecords = new RecordingAuditRecords();
    private Map<UUID, String> legalNames = Map.of();

    @Test
    @DisplayName("system without client id reads as archived, no crash")
    void states_systemWithoutClientId_isArchivedRatherThanFailing() {
        var unprovisioned = system(null);
        var service = service(new RecordingProvisioner(Map.of()));

        var states = service.states(List.of(unprovisioned));

        assertThat(states).containsEntry(unprovisioned.id, new SystemState(true, false, false, null, null));
    }

    @Test
    @DisplayName("one lifecycle-record audit query for the whole list")
    void states_readsOnlyLifecycleRecords_inOneQueryForTheWholeList() {
        var liveClient = UUID.randomUUID();
        var live = system(liveClient);
        var archived = system(UUID.randomUUID());
        var archivedAt = Instant.parse("2026-07-20T09:00:00Z");
        auditRecords.entries = List.of(entry(archived, Action.Deleted, archivedAt));
        legalNames = Map.of(live.participant.id, "North Sea Logistics B.V.");
        var service = service(new RecordingProvisioner(Map.of(liveClient, false)));

        var states = service.states(List.of(live, archived));

        assertThat(auditRecords.queries).containsExactly(
                new RecordingAuditRecords.Query(List.of(live.id.toString(), archived.id.toString()),
                        Set.of(Action.Deleted, Action.Suspended, Action.Unsuspended)));
        assertThat(states)
                .containsEntry(live.id, new SystemState(false, true, false, null, "North Sea Logistics B.V."))
                .containsEntry(archived.id, new SystemState(true, false, false, archivedAt, null));
    }

    @Test
    @DisplayName("archived system never sent to Keycloak")
    void states_systemWithArchiveRecord_isNotReadFromKeycloak() {
        var liveClient = UUID.randomUUID();
        var live = system(liveClient);
        var archived = system(UUID.randomUUID());
        auditRecords.entries = List.of(entry(archived, Action.Deleted, Instant.parse("2026-07-20T09:00:00Z")));
        var provisioner = new RecordingProvisioner(Map.of(liveClient, true));

        service(provisioner).states(List.of(live, archived));

        assertThat(provisioner.requested).containsExactly(List.of(liveClient));
    }

    @Test
    @DisplayName("archived twice: validity ends at the first archive")
    void states_archivedTwice_validUntilIsTheFirstArchive() {
        var archived = system(UUID.randomUUID());
        var firstArchive = Instant.parse("2026-07-20T09:00:00Z");
        auditRecords.entries = List.of(
                entry(archived, Action.Deleted, Instant.parse("2026-08-01T12:00:00Z")),
                entry(archived, Action.Deleted, firstArchive));
        var service = service(new RecordingProvisioner(Map.of()));

        var states = service.states(List.of(archived));

        assertThat(states).containsEntry(archived.id, new SystemState(true, false, false, firstArchive, null));
    }

    @SuppressWarnings("NullAway") // the repository, participant service and recorder are unreachable from states()
    private SystemServiceImpl service(SystemProvisioner provisioner) {
        return new SystemServiceImpl(null, null, provisioner, null, auditRecords, ids -> legalNames);
    }

    @SuppressWarnings("NullAway") // a null client id is the transient not-yet-provisioned state under test
    private static System system(@Nullable UUID keycloakClientId) {
        var participant = new Participant();
        participant.id = UUID.randomUUID();
        var system = new System();
        system.id = UUID.randomUUID();
        system.participant = participant;
        system.keycloakClientId = keycloakClientId;
        return system;
    }

    private static AuditEntryResp entry(System system, Action action, Instant at) {
        return new AuditEntryResp(UUID.randomUUID(), "System", system.id.toString(), action, null, null, null, null,
                at);
    }

    private static AuditEntryResp suspension(System system, String actorRole, boolean cascaded, Instant at) {
        var payload = JsonNodeFactory.instance.objectNode().put("reason", "r");
        if (cascaded) {
            payload.putObject("cascadedFrom").put("participantId", system.participant.id.toString());
        }
        return new AuditEntryResp(UUID.randomUUID(), "System", system.id.toString(), Action.Suspended, null, "r",
                actorRole,
                payload, at);
    }

    private static final Instant T1 = Instant.parse("2026-07-01T09:00:00Z");
    private static final Instant T2 = Instant.parse("2026-07-02T09:00:00Z");
    private static final Instant T3 = Instant.parse("2026-07-03T09:00:00Z");

    private boolean suspendedByAssociation(System system, boolean clientEnabled, List<AuditEntryResp> newestFirst) {
        auditRecords.entries = newestFirst;
        var states = service(
                new RecordingProvisioner(Map.of(Objects.requireNonNull(system.keycloakClientId), clientEnabled)))
                .states(List.of(system));
        return Objects.requireNonNull(states.get(system.id)).suspendedByAssociation();
    }

    @Test
    @DisplayName("direct admin suspension with no unsuspend after it is the association's")
    void states_directAdminSuspensionInForce_isSuspendedByAssociation() {
        var system = system(UUID.randomUUID());
        assertThat(suspendedByAssociation(system, false,
                List.of(suspension(system, Roles.ASSOCIATION_ADMIN, false, T1)))).isTrue();
    }

    @Test
    @DisplayName("a cascaded suspension is not the association's, though an admin wrote it")
    void states_cascadedSuspension_isNotSuspendedByAssociation() {
        var system = system(UUID.randomUUID());
        assertThat(suspendedByAssociation(system, false,
                List.of(suspension(system, Roles.ASSOCIATION_ADMIN, true, T1)))).isFalse();
    }

    @Test
    @DisplayName("the member's own suspension is not the association's")
    void states_requestorSuspension_isNotSuspendedByAssociation() {
        var system = system(UUID.randomUUID());
        assertThat(suspendedByAssociation(system, false,
                List.of(suspension(system, Roles.REQUESTOR, false, T1)))).isFalse();
    }

    @Test
    @DisplayName("a later cascade does not hide an earlier direct admin suspension")
    void states_directAdminSuspensionBeforeACascade_staysSuspendedByAssociation() {
        var system = system(UUID.randomUUID());
        assertThat(suspendedByAssociation(system, false, List.of(
                suspension(system, Roles.ASSOCIATION_ADMIN, true, T2),
                suspension(system, Roles.ASSOCIATION_ADMIN, false, T1)))).isTrue();
    }

    @Test
    @DisplayName("an unsuspend lifts the direct admin suspension before it")
    void states_unsuspendAfterDirectAdminSuspension_liftsIt() {
        var system = system(UUID.randomUUID());
        assertThat(suspendedByAssociation(system, false, List.of(
                suspension(system, Roles.REQUESTOR, false, T3),
                entry(system, Action.Unsuspended, T2),
                suspension(system, Roles.ASSOCIATION_ADMIN, false, T1)))).isFalse();
    }

    @Test
    @DisplayName("an enabled client is never suspended by the association")
    void states_enabledClient_isNotSuspendedByAssociation() {
        var system = system(UUID.randomUUID());
        assertThat(suspendedByAssociation(system, true,
                List.of(suspension(system, Roles.ASSOCIATION_ADMIN, false, T1)))).isFalse();
    }

    /// Answers every bulk read from a fixed map and records which client ids each read asked for.
    private static final class RecordingProvisioner extends UnconfiguredSystemProvisioner {
        private final Map<UUID, Boolean> flags;
        final List<List<UUID>> requested = new ArrayList<>();

        RecordingProvisioner(Map<UUID, Boolean> flags) {
            this.flags = flags;
        }

        @Override
        public Map<UUID, Boolean> enabledFlags(Collection<UUID> keycloakClientIds) {
            requested.add(List.copyOf(keycloakClientIds));
            return flags;
        }
    }
}
