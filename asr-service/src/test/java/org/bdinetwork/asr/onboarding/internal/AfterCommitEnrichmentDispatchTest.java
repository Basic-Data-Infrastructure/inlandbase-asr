package org.bdinetwork.asr.onboarding.internal;

import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import jakarta.enterprise.event.Event;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// The after-commit dispatch fires each triggered event asynchronously exactly once — no retry, no outbox — and keeps
/// the in-flight gauge honest.
class AfterCommitEnrichmentDispatchTest {

    private final List<Object> fired = new ArrayList<>();
    private final CompletableFuture<Object> delivery = new CompletableFuture<>();
    private final EnrichmentInFlight inFlight = new EnrichmentInFlight();

    @SuppressWarnings("unchecked")
    private Event<ExternalEnrichmentTriggered> recordingEvent(boolean throwing) {
        return (Event<ExternalEnrichmentTriggered>) Proxy.newProxyInstance(getClass().getClassLoader(),
                new Class<?>[] { Event.class }, (proxy, method, args) -> {
                    if (!method.getName().equals("fireAsync")) {
                        throw new UnsupportedOperationException(method.getName());
                    }
                    if (throwing) {
                        throw new IllegalStateException("no executor");
                    }
                    fired.add(args[0]);
                    return delivery;
                });
    }

    @Test
    void oneCommittedEvent_firesExactlyOnceAndCountsUntilDelivered() {
        var dispatch = new AfterCommitEnrichmentDispatch(recordingEvent(false), inFlight);
        var triggered = new ExternalEnrichmentTriggered(UUID.randomUUID());

        dispatch.afterTransitionCommitted(triggered);

        assertThat(fired).containsExactly(triggered);
        assertThat(inFlight.count()).isEqualTo(1);
        delivery.complete(triggered);
        assertThat(inFlight.isSettled()).isTrue();
        assertThat(fired).hasSize(1);
    }

    @Test
    void synchronousFireFailure_doesNotLeaveTheGaugeRaised() {
        var dispatch = new AfterCommitEnrichmentDispatch(recordingEvent(true), inFlight);

        assertThatThrownBy(() -> dispatch.afterTransitionCommitted(new ExternalEnrichmentTriggered(UUID.randomUUID())))
                .isInstanceOf(IllegalStateException.class);

        assertThat(inFlight.isSettled()).isTrue();
    }
}
