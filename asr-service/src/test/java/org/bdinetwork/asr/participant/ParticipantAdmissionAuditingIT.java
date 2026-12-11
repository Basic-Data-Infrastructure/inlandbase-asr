package org.bdinetwork.asr.participant;

import java.util.List;
import java.util.Objects;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.AuditFixtures;
import org.bdinetwork.asr.audit.dto.AuditRecordResp;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.OnboardingTransitions;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.participant.exceptions.IdentifierAlreadyHeldException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// Admitting a Participant writes one `Added` audit record for it, inside the approve transaction: it names the
/// admitting admin and the originating onboarding request, and any failure of the approve leaves none. The participant's
/// activity feed does not list it.
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
class ParticipantAdmissionAuditingIT {

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingTransitions transitions;

    @Inject
    ParticipantAdmission admission;

    @Inject
    FakeParticipantOrganizations organizations;

    @Inject
    OnboardingFixtures fixtures;

    private final Actor admin = new Actor(UUID.randomUUID());

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
        AuditFixtures.deleteAllRecords();
        organizations.reset();
    }

    @Test
    void approve_writesOneAddedRecordNamingTheAdminAndTheRequest() {
        var requestId = seedApprovable(OnboardingFixtures.uniqueKvkNumber(), "Audited Admission B.V.");

        var resp = transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        var records = participantRecords(resp.participantId().toString());
        assertThat(records).singleElement().satisfies(record -> {
            assertThat(record.action()).isEqualTo(Action.Added);
            assertThat(record.performedBy()).isEqualTo(admin.sub().toString());
            assertThat(record.payload()).isNotNull();
            assertThat(Objects.requireNonNull(record.payload()).path("onboardingRequestId").asText())
                    .isEqualTo(requestId.toString());
        });
    }

    @Test
    void approve_addedRecordIsNotAFeedEvent() {
        var requestId = seedApprovable(OnboardingFixtures.uniqueKvkNumber(), "Unfed Admission B.V.");

        var resp = transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(participantRecords(resp.participantId().toString())).hasSize(1);
        var kinds = given().when().get("/v1/participants/" + resp.participantId() + "/activities").then()
                .statusCode(200).extract().jsonPath().getList("kind", String.class);
        assertThat(kinds).isEmpty();
    }

    @Test
    void approve_admissionFailsOutright_leavesNoParticipantRecordForTheRequest() {
        var requestId = seedApprovable(OnboardingFixtures.uniqueKvkNumber(), "Failing Admission B.V.");

        ParticipantFixtures.failEveryAdmission();
        assertThatThrownBy(() -> transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON))
                .hasMessageContaining(ParticipantFixtures.ADMISSION_FAILURE);

        assertThat(participantRecordsNaming(requestId)).isEmpty();
    }

    /// The member add fails after the record was written, so only the transaction's rollback can remove it.
    @Test
    void approve_failureAfterTheRecordIsWritten_leavesNoParticipantRecordForTheRequest() {
        var requestId = seedApprovable(OnboardingFixtures.uniqueKvkNumber(),
                FakeParticipantOrganizations.MEMBER_ADD_FAILS_NAME);

        assertThatThrownBy(() -> transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON))
                .hasMessageContaining("Simulated Keycloak organization member add failure");

        assertThat(fixtures.allParticipants()).isEmpty();
        assertThat(participantRecordsNaming(requestId)).isEmpty();
    }

    @Test
    void admit_identifierAlreadyHeld_leavesNoParticipantRecordForTheRerun() {
        var kvkNumber = OnboardingFixtures.uniqueKvkNumber();
        transitions.approve(seedApprovable(kvkNumber, "First Holder B.V."), admin,
                OnboardingFixtures.APPROVE_WITH_REASON);
        var rerun = fixtures.aRequest().identifier(SCHEME_0106, kvkNumber, AttributeWithEvidence.Status.Verified)
                .in(Status.Created).id;

        assertThatThrownBy(() -> fixtures.withRequest(rerun, request -> admission.admit(request, admin)))
                .isInstanceOf(IdentifierAlreadyHeldException.class);

        assertThat(participantRecordsNaming(rerun)).isEmpty();
    }

    private UUID seedApprovable(String kvkNumber, String legalName) {
        return fixtures.aRequest().legalName(legalName).ownedBy(UUID.randomUUID())
                .address("Kade 5", "1011 AB", "Amsterdam", "NL")
                .identifier(SCHEME_0106, kvkNumber, AttributeWithEvidence.Status.Verified).in(Status.NeedsReview).id;
    }

    private List<AuditRecordResp> participantRecords(String entityKey) {
        return allParticipantRecords().stream().filter(r -> r.entityKey().equals(entityKey)).toList();
    }

    private List<AuditRecordResp> participantRecordsNaming(UUID requestId) {
        return allParticipantRecords().stream().filter(
                r -> r.payload() != null
                        && requestId.toString().equals(r.payload().path("onboardingRequestId").asText()))
                .toList();
    }

    private List<AuditRecordResp> allParticipantRecords() {
        return given().when().get("/v1/audit-records").then().statusCode(200).extract().body().jsonPath()
                .getList(".", AuditRecordResp.class).stream().filter(r -> r.entityType().equals("Participant"))
                .toList();
    }
}
