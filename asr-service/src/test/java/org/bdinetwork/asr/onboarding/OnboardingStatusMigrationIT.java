package org.bdinetwork.asr.onboarding;

import java.sql.SQLException;

import javax.sql.DataSource;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.junit.QuarkusTest;

/// Pins the COMP-410 changelog 033 outcome against a real, fully-migrated database.
///
/// @apiNote A `@QuarkusTest` boots against a schema Liquibase has already migrated all the way to head, so by the time
///          this test runs the `onboarding_request_status_check` constraint is already the new one and no row can carry
///          an old-vocabulary literal — inserting one is exactly what the constraint now refuses. That is the
///          changeset's effect made observable: [#oldStatusLiteral_noLongerAccepted] proves the CHECK is the new,
///          narrowed set the old names (Draft, Submitted, UnderReview, ChangesRequested, Approved, Rejected) no longer
///          satisfy, and [#everyNewVocabularyValue_roundTripsThroughTheSameConstraint] proves the six new names
///          round-trip through that same constraint via the fixture seam. Replaying the changeset's UPDATE statements in
///          isolation — seeding an old-named row before 033 runs and asserting the remap mid-migration — would need a
///          second Liquibase `update` invocation stopped at a tag, which this test does not attempt.
@QuarkusTest
@Tag("requires-database")
class OnboardingStatusMigrationIT {

    /// `Instance<DataSource>` (not `DataSource` directly): the no-docker profile deactivates the `<default>` datasource
    /// bean project-wide (`quarkus.datasource.active=false`), and a strict injection point anywhere on the test
    /// classpath — even in a class failsafe alone runs — fails Arc's build-time validation for every `@QuarkusTest`
    /// boot, not just this one. Deferred resolution via `Instance` sidesteps that; this class runs only under failsafe's
    /// `database-integration-tests` execution, where the datasource is active and `get()` succeeds.
    @Inject
    Instance<DataSource> dataSource;

    @Inject
    OnboardingFixtures fixtures;

    @Test
    void oldStatusLiteral_noLongerAccepted() {
        assertThatThrownBy(() -> insertRawStatus("Draft")).isInstanceOf(SQLException.class)
                .hasMessageContaining("onboarding_request_status_check");
    }

    @Test
    void mergedOldNames_noLongerAccepted() {
        assertThatThrownBy(() -> insertRawStatus("Submitted")).isInstanceOf(SQLException.class)
                .hasMessageContaining("onboarding_request_status_check");
        assertThatThrownBy(() -> insertRawStatus("UnderReview")).isInstanceOf(SQLException.class)
                .hasMessageContaining("onboarding_request_status_check");
        assertThatThrownBy(() -> insertRawStatus("ChangesRequested")).isInstanceOf(SQLException.class)
                .hasMessageContaining("onboarding_request_status_check");
        // Not "Approved": COMP-619 renamed the SCREAMING_SNAKE `APPROVED` back to the CamelCase spelling `Approved`,
        // so that literal is a live, accepted value again — coincidentally identical to (but unrelated to) the
        // pre-034 name this test otherwise pins as refused.
        assertThatThrownBy(() -> insertRawStatus("Rejected")).isInstanceOf(SQLException.class)
                .hasMessageContaining("onboarding_request_status_check");
    }

    /// The signatory-verification state is Milestone 2's to introduce, state and edges together, so the constraint
    /// refuses it now. Pins that the vocabulary carries no name the lifecycle cannot reach.
    @Test
    void milestoneTwoWaitingState_notYetAcceptedByTheConstraint() {
        assertThatThrownBy(() -> insertRawStatus("WAITING")).isInstanceOf(SQLException.class)
                .hasMessageContaining("onboarding_request_status_check");
    }

    /// COMP-619 narrows the constraint again: the SCREAMING_SNAKE_CASE predecessors 033/035 minted are refused by the
    /// CamelCase constraint changelog 042 installs.
    @Test
    void screamingSnakeCasePredecessors_noLongerAccepted() {
        assertThatThrownBy(() -> insertRawStatus("CREATED")).isInstanceOf(SQLException.class)
                .hasMessageContaining("onboarding_request_status_check");
        assertThatThrownBy(() -> insertRawStatus("IN_PROGRESS")).isInstanceOf(SQLException.class)
                .hasMessageContaining("onboarding_request_status_check");
        assertThatThrownBy(() -> insertRawStatus("SENT_BACK")).isInstanceOf(SQLException.class)
                .hasMessageContaining("onboarding_request_status_check");
        assertThatThrownBy(() -> insertRawStatus("NEEDS_REVIEW")).isInstanceOf(SQLException.class)
                .hasMessageContaining("onboarding_request_status_check");
        assertThatThrownBy(() -> insertRawStatus("DECLINED")).isInstanceOf(SQLException.class)
                .hasMessageContaining("onboarding_request_status_check");
        assertThatThrownBy(() -> insertRawStatus("CANCELLED")).isInstanceOf(SQLException.class)
                .hasMessageContaining("onboarding_request_status_check");
    }

    /// Every new name is accepted by the migrated constraint and reads back unchanged, seeded through the module's own
    /// fixture seam rather than a raw insert.
    @Test
    void everyNewVocabularyValue_roundTripsThroughTheSameConstraint() {
        for (var status : new Status[] { Status.Created, Status.InProgress, Status.SentBack, Status.NeedsReview,
                Status.Approved, Status.Declined, Status.Cancelled }) {
            var requestId = fixtures.aRequest().legalName("Migration Probe " + status).in(status).id;
            assertThat(fixtures.reload(requestId).status()).isEqualTo(status);
        }
    }

    private void insertRawStatus(String status) throws SQLException {
        try (var connection = dataSource.get().getConnection();
                var statement = connection.prepareStatement("""
                        insert into onboarding_request
                            (request_id, applicant_email, applicant_name, legal_name, intake_country, status,
                             created_at, is_deleted)
                        values (gen_random_uuid(), 'probe@example.com', 'Probe', 'Probe B.V.', 'NL', ?, now(), false)
                        """)) {
            statement.setString(1, status);
            statement.execute();
        }
    }
}
