package org.bdinetwork.asr.onboarding;

import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import javax.sql.DataSource;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;

import org.awaitility.Awaitility;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// The wipe in [OnboardingFixtures#deleteAllOnboardingData] while an asynchronous Review Enrichment Run is still in
/// flight. The run is held inside its transaction on a lock over the request row, the wipe starts and queues behind that
/// lock (or behind the fixture's settle-wait), and the run is then released: it commits an enrichment run record for the
/// request, so a wipe that deleted its rows before that commit dies on `fk_enrichment_run_onboarding_request`. Lock
/// ordering, not timing, enforces the interleaving.
@QuarkusTest
@Tag("requires-database")
class OnboardingWipeRacesEnrichmentIT {

    private static final SchemeUri SOURCE_SCHEME = new SchemeUri("urn:iso6523:0106");
    private static final String APPLICANT_EMAIL = "wanda@wipe.example";

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    OnboardingTransitions transitions;

    @Inject
    FlakyQwReviewEnricher flaky;

    @Inject
    Instance<DataSource> dataSource;

    private FlakyQwReviewEnricher.@Nullable Gate armed;

    @AfterEach
    void disarmAndRelease() {
        flaky.clearGate();
        if (armed != null) {
            armed.release().countDown();
        }
    }

    @Test
    void wipeDuringInFlightEnrichmentRun_waitsForTheRunAndDeletesEverything() throws Exception {
        fixtures.awaitEnrichmentSettled();
        var gate = new FlakyQwReviewEnricher.Gate();
        armed = gate;
        flaky.gate(gate);
        var owner = UUID.randomUUID();
        var requestId = seedSubmitted(owner);
        transitions.submit(requestId, new Actor(owner));
        assertThat(gate.inside().await(20, java.util.concurrent.TimeUnit.SECONDS))
                .as("the async run reached its gate").isTrue();

        var wipeFailure = new AtomicReference<Throwable>();
        var wipe = new Thread(() -> {
            try {
                fixtures.deleteAllOnboardingData();
            } catch (Throwable failure) {
                wipeFailure.set(failure);
            }
        }, "wipe-under-test");
        wipe.start();
        try {
            Awaitility.await().atMost(Duration.ofSeconds(20)).until(() -> wipeIsWaiting(wipe));
        } finally {
            gate.release().countDown();
        }
        wipe.join(Duration.ofSeconds(30));

        assertThat(wipe.isAlive()).as("the wipe finished").isFalse();
        assertThat(wipeFailure.get()).as("the wipe's failure").isNull();
        assertThat(fixtures.countRequestsFiledBy(APPLICANT_EMAIL)).isZero();
    }

    /// True once the wipe is blocked behind the in-flight run: parked inside the fixture's Awaitility settle-wait, or
    /// queued on a Postgres lock held by the run. A park elsewhere (pool acquire, transaction begin) does not count.
    private boolean wipeIsWaiting(Thread wipe) throws Exception {
        var state = wipe.getState();
        if ((state == Thread.State.WAITING || state == Thread.State.TIMED_WAITING)
                && java.util.Arrays.stream(wipe.getStackTrace())
                        .anyMatch(frame -> frame.getClassName().startsWith("org.awaitility."))) {
            return true;
        }
        try (var connection = dataSource.get().getConnection();
                var statement = connection.createStatement();
                var rows = statement.executeQuery(
                        "select count(*) from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()")) {
            rows.next();
            return rows.getLong(1) > 0;
        }
    }

    private UUID seedSubmitted(UUID owner) {
        return fixtures.aRequest().country(SteadyQwSubmissionEnricher.SENTINEL_COUNTRY).ownedBy(owner)
                .applicant("Wanda Wipe", APPLICANT_EMAIL)
                .identifier(SOURCE_SCHEME, "79990001", AttributeWithEvidence.Status.Pending).withoutRegisterExtract()
                .in(OnboardingRequest.Status.InProgress).id;
    }
}
