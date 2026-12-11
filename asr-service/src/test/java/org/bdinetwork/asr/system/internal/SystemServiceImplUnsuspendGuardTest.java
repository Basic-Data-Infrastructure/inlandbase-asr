package org.bdinetwork.asr.system.internal;

import java.lang.reflect.Proxy;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.AuditRecorder;
import org.bdinetwork.asr.audit.dto.AuditEntryResp;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.participant.ParticipantService;
import org.bdinetwork.asr.participant.entity.Participant;
import org.bdinetwork.asr.system.FakeSystemProvisioner;
import org.bdinetwork.asr.system.System;
import org.bdinetwork.asr.system.SystemService.Caller;
import org.bdinetwork.asr.system.exceptions.SystemSuspendedByAssociationException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.node.JsonNodeFactory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Pins that [SystemServiceImpl#unsuspend] itself refuses a member lifting a suspension the association imposed
/// directly, so the rule holds whoever calls the seam, not only the REST resource. The caller's stated role decides; no
/// request identity is in scope here.
class SystemServiceImplUnsuspendGuardTest {

    private static final Actor ACTOR = new Actor(UUID.randomUUID());
    private static final Caller MEMBER = new Caller(ACTOR, false);
    private static final Caller ADMIN = new Caller(ACTOR, true);
    private static final Instant T1 = Instant.parse("2026-07-01T09:00:00Z");

    private final RecordingAuditRecords auditRecords = new RecordingAuditRecords();
    private final List<Action> recorded = new ArrayList<>();
    private final FakeSystemProvisioner provisioner = new FakeSystemProvisioner();
    private final System system = suspendedSystem();

    @Test
    @DisplayName("member lifting a direct association suspension: refused, nothing written, client stays disabled")
    void unsuspend_memberOnDirectAssociationSuspension_isRefused() {
        auditRecords.entries = List.of(suspension(Roles.ASSOCIATION_ADMIN, false));

        assertThatThrownBy(() -> service().unsuspend(system.id, MEMBER, "back"))
                .isInstanceOf(SystemSuspendedByAssociationException.class);

        assertThat(recorded).isEmpty();
        assertThat(clientEnabled()).isFalse();
    }

    @Test
    @DisplayName("association admin lifting a direct association suspension: lifted")
    void unsuspend_adminOnDirectAssociationSuspension_lifts() {
        auditRecords.entries = List.of(suspension(Roles.ASSOCIATION_ADMIN, false));

        service().unsuspend(system.id, ADMIN, "back");

        assertThat(recorded).containsExactly(Action.Unsuspended);
        assertThat(clientEnabled()).isTrue();
    }

    @Test
    @DisplayName("member lifting a cascaded suspension: lifted")
    void unsuspend_memberOnCascadedSuspension_lifts() {
        auditRecords.entries = List.of(suspension(Roles.ASSOCIATION_ADMIN, true));

        service().unsuspend(system.id, MEMBER, "back");

        assertThat(recorded).containsExactly(Action.Unsuspended);
        assertThat(clientEnabled()).isTrue();
    }

    @Test
    @DisplayName("member lifting its own suspension: lifted")
    void unsuspend_memberOnOwnSuspension_lifts() {
        auditRecords.entries = List.of(suspension(Roles.REQUESTOR, false));

        service().unsuspend(system.id, MEMBER, "back");

        assertThat(recorded).containsExactly(Action.Unsuspended);
        assertThat(clientEnabled()).isTrue();
    }

    private boolean clientEnabled() {
        return Boolean.TRUE
                .equals(provisioner.enabledFlags(List.of(system.keycloakClientId)).get(system.keycloakClientId));
    }

    private SystemServiceImpl service() {
        AuditRecorder recorder = (type, key, action, actor, reason, payload) -> recorded.add(action);
        return new SystemServiceImpl(new SingleSystemRepository(system), lockingParticipantService(), provisioner,
                recorder, auditRecords, ids -> Map.of());
    }

    /// Unsuspend reaches the participant service only to lock the owner; the proxy serves the system's own participant
    /// for that and fails any other call.
    private ParticipantService lockingParticipantService() {
        return (ParticipantService) Proxy.newProxyInstance(getClass().getClassLoader(),
                new Class<?>[] { ParticipantService.class }, (proxy, method, args) -> {
                    if (method.getName().equals("requireParticipantForUpdate")) {
                        return system.participant;
                    }
                    throw new UnsupportedOperationException(method.getName());
                });
    }

    private System suspendedSystem() {
        var participant = new Participant();
        participant.id = UUID.randomUUID();
        var created = new System();
        created.id = UUID.randomUUID();
        created.participant = participant;
        created.name = "Logiflow ERP";
        created.keycloakClientId = provisioner.createClient(created.id, created.name);
        provisioner.suspend(created.keycloakClientId);
        return created;
    }

    private AuditEntryResp suspension(String actorRole, boolean cascaded) {
        var payload = JsonNodeFactory.instance.objectNode().put("reason", "r");
        if (cascaded) {
            payload.putObject("cascadedFrom").put("participantId", system.participant.id.toString());
        }
        return new AuditEntryResp(UUID.randomUUID(), "System", system.id.toString(), Action.Suspended, null, "r",
                actorRole, payload,
                T1);
    }
}
