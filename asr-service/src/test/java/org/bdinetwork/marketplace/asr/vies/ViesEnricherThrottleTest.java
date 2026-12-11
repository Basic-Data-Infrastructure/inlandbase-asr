package org.bdinetwork.marketplace.asr.vies;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;
import java.util.logging.Logger;

import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Response;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.EnrichmentView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.onboarding.WriteBackDoubles.RecordingEvidenceWriter;
import org.bdinetwork.marketplace.asr.onboarding.WriteBackDoubles.RecordingRequestWriter;
import org.jboss.logmanager.ExtLogRecord;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// How the VIES step answers VIES throttling: every throttle form is `vies-service-busy` and retried. Plain POJO test,
/// the client a lambda.
class ViesEnricherThrottleTest {

    private static final SchemeUri VAT = new SchemeUri("urn:bdi:legal-id:vat");
    private static final String VAT_NUMBER = "BE0439291125";

    private final RecordingRequestWriter requestWriter = new RecordingRequestWriter();
    private final RecordingEvidenceWriter evidenceWriter = new RecordingEvidenceWriter();
    private final FakeTime time = new FakeTime();

    /// VIES throttles with an HTTP-200 fault body naming the cap it hit; each form is busy and worth retrying.
    @ParameterizedTest
    @ValueSource(strings = { "SERVER_BUSY", "GLOBAL_MAX_CONCURRENT_REQ", "GLOBAL_MAX_CONCURRENT_REQ_TIME",
            "MS_MAX_CONCURRENT_REQ", "MS_MAX_CONCURRENT_REQ_TIME" })
    void enrich_throttleFault_isServiceBusyAndRetried(String faultCode) {
        var calls = new AtomicInteger();
        ViesClient client = req -> {
            calls.incrementAndGet();
            return fault(faultCode);
        };

        assertThatThrownBy(() -> enricher(client).enrich(requestWith(VAT_NUMBER))).hasMessage("vies-service-busy");
        assertThat(calls).hasValue(3);
    }

    /// An HTTP 429 from the gateway in front of VIES is the same busy answer.
    @Test
    void enrich_http429_isServiceBusyAndRetried() {
        var calls = new AtomicInteger();
        ViesClient client = req -> {
            calls.incrementAndGet();
            throw new WebApplicationException(Response.status(429).build());
        };

        assertThatThrownBy(() -> enricher(client).enrich(requestWith(VAT_NUMBER))).hasMessage("vies-service-busy");
        assertThat(calls).hasValue(3);
    }

    /// A concurrency cap with no wait time pauses the busy backoff, growing per attempt, not the short linear backoff.
    @ParameterizedTest
    @ValueSource(strings = { "MS_MAX_CONCURRENT_REQ", "GLOBAL_MAX_CONCURRENT_REQ" })
    void enrich_concurrencyCapWithoutWaitTime_pausesTheBusyBackoff(String faultCode) {
        ViesClient client = req -> fault(faultCode);

        assertThatThrownBy(() -> throttled(client).enrich(requestWith(VAT_NUMBER))).hasMessage("vies-service-busy");
        assertThat(time.pauses).containsExactly(Duration.ofSeconds(3), Duration.ofSeconds(6));
    }

    /// The busy backoff stays within the step's time budget: a pause that would overrun it is not taken.
    @Test
    void enrich_busyBackoffBeyondTheBudget_failsWithoutThatPause() {
        var calls = new AtomicInteger();
        ViesClient client = req -> {
            calls.incrementAndGet();
            return fault("MS_MAX_CONCURRENT_REQ");
        };

        assertThatThrownBy(() -> throttled(client).enrich(requestWith(VAT_NUMBER), Duration.ofSeconds(5)))
                .hasMessage("vies-service-busy");
        assertThat(time.pauses).containsExactly(Duration.ofSeconds(3));
        assertThat(calls).hasValue(2);
    }

    /// A busy answer that is not a concurrency cap keeps the linear backoff.
    @Test
    void enrich_serverBusy_pausesTheLinearBackoff() {
        ViesClient client = req -> fault("SERVER_BUSY");

        assertThatThrownBy(() -> throttled(client).enrich(requestWith(VAT_NUMBER))).hasMessage("vies-service-busy");
        assertThat(time.pauses).containsExactly(Duration.ofMillis(250), Duration.ofMillis(500));
    }

    /// A Retry-After in seconds replaces the backoff before the next call.
    @Test
    void enrich_retryAfterSeconds_pausesThatLong() {
        ViesClient client = req -> {
            throw new WebApplicationException(Response.status(429).header("Retry-After", "5").build());
        };

        assertThatThrownBy(() -> throttled(client).enrich(requestWith(VAT_NUMBER))).hasMessage("vies-service-busy");
        assertThat(time.pauses).containsExactly(Duration.ofSeconds(5), Duration.ofSeconds(5));
    }

    /// A Retry-After given as an HTTP date is read against the clock.
    @Test
    void enrich_retryAfterHttpDate_pausesUntilThatTime() {
        ViesClient client = req -> {
            var at = DateTimeFormatter.RFC_1123_DATE_TIME.format(time.now().plusSeconds(7).atZone(ZoneOffset.UTC));
            throw new WebApplicationException(Response.status(503).header("Retry-After", at).build());
        };

        assertThatThrownBy(() -> throttled(client).enrich(requestWith(VAT_NUMBER)))
                .hasMessage("vies-service-unavailable");
        assertThat(time.pauses).containsExactly(Duration.ofSeconds(7), Duration.ofSeconds(7));
    }

    /// A wait time above vies.retry.max-wait is never honoured: the check fails at once.
    @Test
    void enrich_retryAfterAboveTheCap_failsWithoutWaiting() {
        var calls = new AtomicInteger();
        ViesClient client = req -> {
            calls.incrementAndGet();
            throw new WebApplicationException(Response.status(429).header("Retry-After", "3600").build());
        };

        assertThatThrownBy(() -> throttled(client).enrich(requestWith(VAT_NUMBER))).hasMessage("vies-service-busy");
        assertThat(time.pauses).isEmpty();
        assertThat(calls).hasValue(1);
    }

    /// A wait time under the cap that does not fit what is left of the budget fails at once too.
    @Test
    void enrich_retryAfterBeyondTheBudget_failsWithoutWaiting() {
        var calls = new AtomicInteger();
        ViesClient client = req -> {
            calls.incrementAndGet();
            throw new WebApplicationException(Response.status(429).header("Retry-After", "5").build());
        };

        assertThatThrownBy(() -> throttled(client).enrich(requestWith(VAT_NUMBER), Duration.ofSeconds(4)))
                .hasMessage("vies-service-busy");
        assertThat(time.pauses).isEmpty();
        assertThat(calls).hasValue(1);
    }

    /// Without a wait time a 429 keeps the linear backoff.
    @Test
    void enrich_http429WithoutRetryAfter_pausesTheLinearBackoff() {
        ViesClient client = req -> {
            throw new WebApplicationException(Response.status(429).build());
        };

        assertThatThrownBy(() -> throttled(client).enrich(requestWith(VAT_NUMBER))).hasMessage("vies-service-busy");
        assertThat(time.pauses).containsExactly(Duration.ofMillis(250), Duration.ofMillis(500));
    }

    /// Each failed attempt logs what VIES actually said for a fault-body answer, with the VAT number masked.
    @Test
    void enrich_faultAnswer_logsTheFaultCodeAndThePauseOfEachAttempt() {
        ViesClient client = req -> fault("MS_MAX_CONCURRENT_REQ");

        var lines = loggedWhile(() -> throttled(client).enrich(requestWith(VAT_NUMBER)));

        assertThat(lines).hasSize(3).noneMatch(line -> line.contains(VAT_NUMBER));
        assertThat(lines.get(0)).isEqualTo("VIES check for BE*******125, attempt 1 of 3, failed: vies-service-busy"
                + " (VIES answered MS_MAX_CONCURRENT_REQ, wait given none); pausing PT3S before the next attempt");
        assertThat(lines.get(2)).isEqualTo("VIES check for BE*******125 failed after 3 attempt(s): vies-service-busy"
                + " (VIES answered MS_MAX_CONCURRENT_REQ, wait given none); no further attempt");
    }

    /// Each failed attempt logs the HTTP status VIES answered and the wait time it gave.
    @Test
    void enrich_httpAnswer_logsTheStatusAndTheWaitGiven() {
        ViesClient client = req -> {
            throw new WebApplicationException(Response.status(429).header("Retry-After", "5").build());
        };

        var lines = loggedWhile(() -> throttled(client).enrich(requestWith(VAT_NUMBER)));

        assertThat(lines).hasSize(3);
        assertThat(lines.get(1)).isEqualTo("VIES check for BE*******125, attempt 2 of 3, failed: vies-service-busy"
                + " (VIES answered HTTP 429, wait given PT5S); pausing PT5S before the next attempt");
        assertThat(lines.get(2)).isEqualTo("VIES check for BE*******125 failed after 3 attempt(s): vies-service-busy"
                + " (VIES answered HTTP 429, wait given PT5S); no further attempt");
    }

    /// Runs `enrich`, expecting it to fail, and returns the INFO lines the step logged meanwhile.
    private static List<String> loggedWhile(Runnable enrich) {
        var lines = new ArrayList<String>();
        var collector = new Handler() {

            @Override
            public void publish(LogRecord logRecord) {
                if (logRecord.getLevel().intValue() == Level.INFO.intValue()) {
                    lines.add(((ExtLogRecord) logRecord).getFormattedMessage());
                }
            }

            @Override
            public void flush() {
                // Nothing buffered.
            }

            @Override
            public void close() {
                // Nothing to release.
            }
        };
        var log = Logger.getLogger(ViesEnricher.class.getName());
        log.addHandler(collector);
        try {
            assertThatThrownBy(enrich::run).isInstanceOf(IllegalStateException.class);
        } finally {
            log.removeHandler(collector);
        }
        return lines;
    }

    /// The step on the fake clock, with the production retry settings.
    private ViesEnricher throttled(ViesClient client) {
        return new ViesEnricher(client, Optional.empty(), Optional.empty(), new ViesEnricher.RetryPolicy(3,
                Duration.ofMillis(250), Duration.ofSeconds(3), Duration.ofSeconds(10)), requestWriter, evidenceWriter,
                time);
    }

    private ViesEnricher enricher(ViesClient client) {
        return new ViesEnricher(client, Optional.empty(), Optional.empty(), 3, Duration.ZERO, requestWriter,
                evidenceWriter);
    }

    private static CheckVatResponse fault(String code) {
        return new CheckVatResponse(null, null, null, false, List.of(new CheckVatResponse.ErrorWrapper(code, code)));
    }

    private static EnrichmentView requestWith(String vatValue) {
        var request = new OnboardingRequest();
        request.intakeCountry = "BE";
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(VAT, vatValue);
        identifier.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(identifier);
        return EnrichmentView.of(request);
    }

    /// A clock that only moves when the step pauses, recording each pause instead of sleeping.
    static final class FakeTime implements ViesEnricher.Time {

        static final Instant START = Instant.parse("2026-11-23T10:32:00Z");

        final List<Duration> pauses = new ArrayList<>();
        private long nanos;

        @Override
        public long nanoTime() {
            return nanos;
        }

        @Override
        public Instant now() {
            return START.plusNanos(nanos);
        }

        @Override
        public void sleep(Duration pause) {
            pauses.add(pause);
            nanos += pause.toNanos();
        }
    }
}
