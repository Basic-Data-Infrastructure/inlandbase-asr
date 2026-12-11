package org.bdinetwork.asr.onboarding.internal.persistence;

import java.time.Instant;
import java.util.List;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.internal.EnrichmentRunRecord;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;

/// Pins that [EnrichmentRunRecordRepository#latestForEach] picks the newest non-deleted run per request in the
/// database, so one row per request is materialised however many runs each request has.
@QuarkusTest
@Tag("requires-database")
class EnrichmentRunRecordRepositoryDbTest {

    @Inject
    EnrichmentRunRecordRepository repository;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    Instance<SessionFactory> sessionFactory;

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    void latestForEach_returnsTheNewestNonDeletedRunAndLoadsOnlyThatRow() {
        var request = fixtures.aRequest().in(Status.NeedsReview);
        var now = Instant.now();
        fixtures.seedEnrichmentRun(request.id, EnrichmentRunRecord.Status.FAILED, now.minusSeconds(7200), false);
        var newestKept = fixtures.seedEnrichmentRun(request.id, EnrichmentRunRecord.Status.SUCCEEDED,
                now.minusSeconds(3600), false);
        fixtures.seedEnrichmentRun(request.id, EnrichmentRunRecord.Status.CONFLICT, now.minusSeconds(60), true);

        var statistics = sessionFactory.get().getStatistics();
        statistics.clear();
        var latest = QuarkusTransaction.requiringNew().call(() -> {
            var found = repository.latestForEach(List.of(request.id));
            assertThat(found).containsOnlyKeys(request.id);
            return java.util.Objects.requireNonNull(found.get(request.id)).id;
        });

        assertThat(latest).isEqualTo(newestKept);
        assertThat(statistics.getEntityStatistics(EnrichmentRunRecord.class.getName()).getLoadCount()).isEqualTo(1);
    }
}
