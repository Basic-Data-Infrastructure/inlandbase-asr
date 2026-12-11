package org.bdinetwork.asr.onboarding;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// Measures the query cost of the admin-queue listing's own read — a page of onboarding requests, each with its
/// decision-attribute join rows and the EAGER [org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute] each one
/// carries, all touched inside the loading transaction — to pin the number rather than reason about the mapping.
///
/// Measured with 10 requests, each carrying 3 join rows (so 30 join rows and 30 EAGER attribute loads if resolved one
/// row at a time): loading
/// [org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository#listActiveOldestFirst] and then
/// touching every request's `decisionAttributes` costs exactly 2 prepared statements, not 1 + N + N*M, verified against
/// the actual SQL (`quarkus.hibernate-orm.log.sql=true`) rather than assumed from the mapping:
///
/// 1. the request list itself (`select ... from onboarding_request ...`);
/// 2. one batched load of every touched request's `decisionAttributes` collection (the same multi-owner batching,
///    triggered here because all 10 requests are touched from one already-materialized list rather than one at a time),
///    with a `LEFT JOIN` onto `onboarding_decision_attribute` in that same statement for the EAGER association — never a
///    secondary select per row.
///
/// The count is measured rather than reasoned about, and this test exists to catch a Hibernate upgrade regressing
/// statement 2 back to a secondary select per row.
@QuarkusTest
@Tag("requires-database")
class OnboardingRequestDecisionAttributeFetchTest {

    /// Fewer than the configured batch size, so every seeded request's `decisionAttributes` collection batches into
    /// one statement.
    private static final int REQUEST_COUNT = 10;

    private static final int ATTRIBUTES_PER_REQUEST = 3;

    /// Exceeds 16, the fetch batch size this Quarkus version applies when `quarkus.hibernate-orm.fetch.batch-size` is
    /// unset. Below the configured batch size, so all requests still batch into one statement.
    private static final int CROSSING_REQUEST_COUNT = 17;

    /// The `quarkus.hibernate-orm.fetch.batch-size` in effect, read from config so the margins above are checked
    /// against the real value.
    @ConfigProperty(name = "quarkus.hibernate-orm.fetch.batch-size")
    int configuredBatchSize;

    @Inject
    OnboardingFixtures fixtures;

    /// `listActiveOldestFirst` is unbounded and reads the shared DevServices Postgres: without this, a run where other
    /// test classes left onboarding requests behind spreads this test's 10 seeded requests across more than one
    /// Hibernate collection-batch, inflating the statement count in a way that depends on execution order rather than on
    /// the mapping.
    @BeforeEach
    void wipeExistingOnboardingData() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    void loadingAPageOfRequestsWithTheirDecisionAttributes_costsTwoStatementsNotOnePerRow() {
        var requestIds = seedRequestsWithAttributes(REQUEST_COUNT);

        var statementCount = fixtures.statementCountLoadingRequestsWithDecisionAttributes(requestIds);

        assertThat(statementCount).isEqualTo(2);
    }

    /// Pins that the statement count does not depend on the fetch batch size Quarkus applies when none is set.
    /// [#CROSSING_REQUEST_COUNT] exceeds that size, so two statements hold only because the configured batch size is
    /// larger. A configured batch size below [#CROSSING_REQUEST_COUNT] splits the load and costs 3 statements.
    @Test
    void loadingAPageOfRequestsWithTheirDecisionAttributes_staysAtTwoStatementsPastTheOldAmbientDefault() {
        assertThat(configuredBatchSize).as("quarkus.hibernate-orm.fetch.batch-size")
                .isGreaterThanOrEqualTo(CROSSING_REQUEST_COUNT);
        var requestIds = seedRequestsWithAttributes(CROSSING_REQUEST_COUNT);

        var statementCount = fixtures.statementCountLoadingRequestsWithDecisionAttributes(requestIds);

        assertThat(statementCount).isEqualTo(2);
    }

    private List<UUID> seedRequestsWithAttributes(int requestCount) {
        var requestIds = new ArrayList<UUID>();
        for (int i = 0; i < requestCount; i++) {
            var requestId = fixtures.aRequest().withoutSignedTermsAndConditions().in(Status.NeedsReview).id;
            for (int j = 0; j < ATTRIBUTES_PER_REQUEST; j++) {
                fixtures.persistDecisionAttributeDirectly(requestId, "fetch-test-decision-" + j, false);
            }
            requestIds.add(requestId);
        }
        return requestIds;
    }
}
