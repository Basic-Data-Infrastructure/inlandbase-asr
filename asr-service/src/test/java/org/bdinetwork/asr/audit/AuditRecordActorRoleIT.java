package org.bdinetwork.asr.audit;

import java.util.Map;
import java.util.Set;
import java.util.UUID;

import jakarta.inject.Inject;
import jakarta.ws.rs.core.MediaType;

import org.bdinetwork.asr.audit.dto.AuditRecordResp;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.AttributeTransitions;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.participant.FakeCallerOrganizationClaim;
import org.bdinetwork.asr.participant.TokenCallerOrganizationClaim;
import org.bdinetwork.asr.participant.entity.Participant;
import org.bdinetwork.asr.system.FakeSystemProvisioner;
import org.bdinetwork.asr.system.System;
import org.bdinetwork.asr.system.SystemRepository;
import org.bdinetwork.asr.system.dto.SystemSuspendReq;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.security.runtime.QuarkusPrincipal;
import io.quarkus.security.runtime.QuarkusSecurityIdentity;
import io.quarkus.test.junit.QuarkusMock;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestIdentityAssociation;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// The single role under which the actor acted (TDR-CORE-0080) is stored on the audit record at write time and read
/// back as `actorRole` through the real recorder and `GET /v1/audit-records`.
@QuarkusTest
@Tag("requires-database")
class AuditRecordActorRoleIT {

    private static final String VERIFICATION = "Verification";
    private static final String ACTOR_SUB = "4c2d9e1f-0a3b-4c5d-8e6f-7a8b9c0d1e2f";

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    SystemRepository systemRepository;

    @Inject
    FakeSystemProvisioner systemProvisioner;

    @Inject
    AuditRecorder recorder;

    @Inject
    AuditRecordQuery auditRecords;

    @Inject
    TestIdentityAssociation testIdentity;

    @Test
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void systemSuspendedByARequestor_recordsTheRequestorRole() {
        var keycloakId = systemProvisioner.createClient(UUID.randomUUID(), "Roles Suspend");
        var orgId = UUID.randomUUID();
        var participantId = fixtures.persistBareParticipant(
                Participant.Status.Active,
                orgId);
        var alias = "urn_iso6523_0106_" + orgId.toString().replace("-", "");
        QuarkusMock.installMockForType(
                new FakeCallerOrganizationClaim(Map.of(alias, Map.of("id", orgId.toString()))),
                TokenCallerOrganizationClaim.class);
        var systemId = QuarkusTransaction.requiringNew().call(() -> {
            var s = new System();
            s.participant = fixtures.reloadParticipant(participantId);
            s.name = "Roles Suspend";
            s.keycloakClientId = keycloakId;
            systemRepository.persist(s);
            return s.id;
        });

        given().contentType(MediaType.APPLICATION_JSON).body(new SystemSuspendReq("maintenance"))
                .when().post("/v1/systems/" + systemId + "/suspend").then().statusCode(204);

        asAdmin();
        assertThat(roleOf("System", systemId.toString(), Action.Suspended)).isEqualTo(Roles.REQUESTOR);
    }

    @Test
    @TestSecurity(user = ACTOR_SUB, roles = { Roles.ASSOCIATION_ADMIN, "offline_access", "uma_authorization",
            "default-roles-asr" })
    void associationAdminDecision_recordsTheAdminRoleAmongKeycloakDefaults() {
        var requestId = fixtures.aRequest().withoutSigningAuthority().in(OnboardingRequest.Status.NeedsReview).id;

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/" + requestId + "/decisions/contact-person-identity/verify")
                .then().statusCode(204);

        assertThat(roleOf(AttributeTransitions.DECISION_AUDIT_ENTITY_TYPE, requestId.toString(), Action.Modified))
                .isEqualTo(Roles.ASSOCIATION_ADMIN);
    }

    @Test
    @TestSecurity(user = ACTOR_SUB, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void identityHoldingBothPersonRoles_recordsTheAdminRole() {
        assertThat(roleRecordedFor(ACTOR_SUB)).isEqualTo(Roles.ASSOCIATION_ADMIN);
    }

    @Test
    @TestSecurity(user = ACTOR_SUB, roles = Roles.READ_CLAIMS)
    void serviceAccountIdentity_recordsTheSystemRole() {
        assertThat(roleRecordedFor(ACTOR_SUB)).isEqualTo(AuditRecordResp.SYSTEM_ACTOR_ROLE);
    }

    @Test
    @TestSecurity(user = ACTOR_SUB, roles = { "offline_access", "uma_authorization" })
    void identityWithoutAnAsrRole_recordsNoRole() {
        assertThat(roleRecordedFor(ACTOR_SUB)).isNull();
    }

    @Test
    void recordWithoutAuthenticatedIdentity_recordsNoRole() {
        assertThat(roleRecordedFor(UUID.randomUUID().toString())).isNull();
    }

    @Test
    @TestSecurity(user = ACTOR_SUB, roles = Roles.ASSOCIATION_ADMIN)
    void recordForAnActorOtherThanTheCurrentIdentity_recordsNoRole() {
        assertThat(roleRecordedFor(UUID.randomUUID().toString())).isNull();
    }

    private void asAdmin() {
        testIdentity.setTestIdentity(QuarkusSecurityIdentity.builder().setPrincipal(new QuarkusPrincipal("admin"))
                .addRoles(Set.of(Roles.ASSOCIATION_ADMIN)).build());
    }

    private @Nullable String roleOf(String entityType, String entityKey, Action action) {
        return given().when().get("/v1/audit-records").then().statusCode(200).extract().jsonPath()
                .getString("find { it.entityType == '%s' && it.entityKey == '%s' && it.action == '%s' }.actorRole"
                        .formatted(entityType, entityKey, action));
    }

    /// Writes one record for `actor` through the real recorder and returns the role it stored.
    private @Nullable String roleRecordedFor(String actor) {
        var key = UUID.randomUUID().toString();
        QuarkusTransaction.requiringNew()
                .run(() -> recorder.record(VERIFICATION, key, Action.Modified, actor, null, null));
        return QuarkusTransaction.requiringNew()
                .call(() -> auditRecords.listForEntity(VERIFICATION, key).getFirst().actorRole());
    }
}
