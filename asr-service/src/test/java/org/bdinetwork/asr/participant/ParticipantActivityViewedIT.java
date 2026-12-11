package org.bdinetwork.asr.participant;

import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.audit.AuditRecorder;
import org.bdinetwork.asr.config.Roles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// A `Viewed` audit record is not a participant event: the participant's activity feed does not list it.
@QuarkusTest
@Tag("requires-database")
class ParticipantActivityViewedIT {

    @Inject
    AuditRecorder auditRecorder;

    @Test
    @DisplayName("a Viewed record against the participant leaves the feed with its suspend event only")
    @TestSecurity(user = "participant-viewed-admin", roles = Roles.ASSOCIATION_ADMIN)
    void viewedRecord_isNotInTheParticipantFeed() {
        var participantId = ParticipantFixtures.anActiveParticipant();
        QuarkusTransaction.requiringNew().run(() -> {
            auditRecorder.record("Participant", participantId.toString(), Action.Suspended,
                    UUID.randomUUID().toString(), null, null);
            auditRecorder.record("Participant", participantId.toString(), Action.Viewed,
                    UUID.randomUUID().toString(), null, null);
        });

        var kinds = given().when().get("/v1/participants/" + participantId + "/activities").then().statusCode(200)
                .extract().jsonPath().getList("kind", String.class);

        assertThat(kinds).containsExactly("suspended");
    }
}
