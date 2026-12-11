package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Singleton;
import jakarta.persistence.EntityManager;

import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.onboarding.gleif.GleifEnricher;
import org.jspecify.annotations.Nullable;

/// Test-only [ReviewEnricher] for the sentinel Intake Country `QW` (COMP-192, reshaped by ADR-00030, step-owned by
/// COMP-308): the review-start (external register) enricher whose single composed step throws while [#failing] is set —
/// the broken-register case — and once healed deterministically derives one LEI-scheme identifier from the request's
/// source number (idempotent per request, TDR-CORE-0008 B3 same-value no-op on re-run), written back by the step itself
/// through the core-owned [OnboardingRequestWriter] (COMP-308). Together with [SteadyQwSubmissionEnricher] it lets
/// [MultiEnricherRunIT] prove that review-start resolves only the review family, that the MANUAL trigger runs both
/// families, and that a review-family failure never costs the submission family's already-recorded Evidence.
@Singleton
public class FlakyQwReviewEnricher implements ReviewEnricher {

    static final String FAILURE_REASON = "QW register unreachable";
    static final SchemeUri LEI_SCHEME = new SchemeUri("urn:iso6523:0199");
    static final SchemeUri SOURCE_SCHEME = new SchemeUri("urn:iso6523:0106");

    private final AtomicBoolean failing = new AtomicBoolean(false);

    private final List<EnrichmentStep<?>> steps;

    private final AtomicReference<@Nullable Gate> gate = new AtomicReference<>();

    FlakyQwReviewEnricher(OnboardingRequestWriter requestWriter, Instance<EntityManager> entityManager) {
        this.steps = List.of(new FlakyStep(requestWriter, entityManager));
    }

    /// A one-shot pause inside the step: the next run takes a row lock on its request, counts down [Gate#inside], and
    /// blocks until [Gate#release] counts down, so a test can hold an asynchronous run in flight at a known point.
    record Gate(CountDownLatch inside, CountDownLatch release) {

        Gate() {
            this(new CountDownLatch(1), new CountDownLatch(1));
        }
    }

    void gate(Gate nextRunGate) {
        gate.set(nextRunGate);
    }

    /// Disarms a gate no run has consumed.
    void clearGate() {
        gate.set(null);
    }

    /// The LEI this enricher derives for a request whose source identifier carries `sourceNumber` — deterministic per
    /// request, so a re-run is an idempotent gatekeeper no-op.
    static IdentifierUri reviewLeiFor(String sourceNumber) {
        return new IdentifierUri(LEI_SCHEME, "QWLEI." + sourceNumber);
    }

    void failing(boolean shouldFail) {
        failing.set(shouldFail);
    }

    @Override
    public String getName() {
        return "FlakyQwReviewEnricher";
    }

    @Override
    public boolean supports(String intakeCountry) {
        return SteadyQwSubmissionEnricher.SENTINEL_COUNTRY.equals(intakeCountry);
    }

    @Override
    public List<EnrichmentStep<?>> steps() {
        return steps;
    }

    /// The flaky step: throws while the enricher is set failing (the loop catches it as this enricher's FAILED
    /// outcome), else derives the deterministic LEI and writes it back.
    private final class FlakyStep implements EnrichmentStep<DerivedIdentifier> {

        private final OnboardingRequestWriter requestWriter;
        private final Instance<EntityManager> entityManager;

        private FlakyStep(OnboardingRequestWriter requestWriter, Instance<EntityManager> entityManager) {
            this.requestWriter = requestWriter;
            this.entityManager = entityManager;
        }

        @Override
        public String getName() {
            return "FlakyQwStep";
        }

        @Override
        public EnrichmentResult<DerivedIdentifier> enrich(EnrichmentView request) {
            pauseAtGate(request);
            if (failing.get()) {
                throw new IllegalStateException(FAILURE_REASON);
            }
            var source = request.identifiersUnder(SOURCE_SCHEME).getFirst();
            return new EnrichmentResult<>(
                    List.of(new DerivedIdentifier(reviewLeiFor(source.value()), source,
                            GleifEnricher.EVIDENCE_TYPE)));
        }

        /// Holds the run's transaction open on a key-share lock over the request row, as the run's own inserts do once
        /// they reference it, until the test releases it.
        private void pauseAtGate(EnrichmentView request) {
            var pause = gate.getAndSet(null);
            if (pause == null) {
                return;
            }
            entityManager.get()
                    .createNativeQuery("select 1 from onboarding_request where request_id = ?1 for key share")
                    .setParameter(1, request.requestId()).getResultList();
            pause.inside().countDown();
            try {
                if (!pause.release().await(30, TimeUnit.SECONDS)) {
                    throw new IllegalStateException("gate never released");
                }
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException("interrupted at gate", interrupted);
            }
        }

        @Override
        public void write(List<DerivedIdentifier> survivors, OnboardingRequest request) {
            for (var derived : survivors) {
                requestWriter.writeIdentifier(request, derived.identifier(), derived.source(), derived.evidenceType(),
                        derived.note());
            }
        }
    }
}
