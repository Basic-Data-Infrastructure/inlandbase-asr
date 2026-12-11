package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.audit.dto.AuditRecordResp;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.participant.ParticipantFixtures;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// The approve fill of the decision rows and the audit entry land in the SAME write as the decision. That is only
/// provable from the failing side: an approve that dies after the fill must leave every row `Pending`, and no audit
/// entry either.
///
/// @implNote [ParticipantFixtures#failEveryAdmission] swaps in an admission that throws, which fails the approve
///           transaction after the decision rows are filled — the ordering inside the verb is what makes this test
///           say something.
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
class AttributeRequirementIdAcceptanceRollbackIT {

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingTransitions transitions;

    @Inject
    AttributeTransitions attributes;

    @Inject
    OnboardingFixtures fixtures;

    private final Actor admin = new Actor(UUID.randomUUID());

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    void approve_thatFailsAfterFillingTheDecisions_leavesThemPendingAndNoAuditEntry() {
        var requestId = fixtures.aRequest()
                .identifier(SCHEME_0106, OnboardingFixtures.uniqueKvkNumber(), AttributeWithEvidence.Status.Verified)
                .in(Status.NeedsReview).id;

        ParticipantFixtures.failEveryAdmission();
        assertThatThrownBy(() -> transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON))
                .hasMessageContaining(ParticipantFixtures.ADMISSION_FAILURE);

        assertThat(attributes.decisionAnswers(requestId)).isNotEmpty()
                .allSatisfy((decisionId, status) -> assertThat(status).isEqualTo(AttributeWithEvidence.Status.Pending));
        assertThat(auditEntries(requestId, Status.Approved)).isEmpty();
    }

    private List<AuditRecordResp> auditEntries(UUID requestId, Status to) {
        return given().when().get("/v1/audit-records").then().statusCode(200).extract().body().jsonPath()
                .getList(".", AuditRecordResp.class).stream()
                .filter(record -> record.entityKey().equals(requestId.toString()) && record.payload() != null
                        && record.payload().path("to").asText().equals(to.name()))
                .toList();
    }
}
