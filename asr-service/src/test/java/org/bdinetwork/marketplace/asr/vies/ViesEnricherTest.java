package org.bdinetwork.marketplace.asr.vies;

import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.EnrichmentView;
import org.bdinetwork.asr.onboarding.StubViesClient;
import org.bdinetwork.asr.onboarding.VatValidity;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.onboarding.WriteBackDoubles.RecordingEvidenceWriter;
import org.bdinetwork.marketplace.asr.onboarding.WriteBackDoubles.RecordingRequestWriter;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Plain POJO unit test of the VIES VAT-validity enricher (COMP-195, step-owned by COMP-308), client stubbed at the
/// [ViesClient] interface — no network. Pins the oracle contract: a valid/invalid verdict rides back as a
/// [VatValidity] fact (never a derived identifier), a fault carried in VIES's HTTP-200 body becomes THIS enricher's
/// thrown failure (COMP-192 isolation), a missing VAT number is nothing-to-run, and the consultation number is present
/// only when a requester VAT was configured and sent. Since COMP-308 this step is the sole owner of the VAT-validity
/// write-back: its own [ViesEnricher#write] lands each verdict as append-only `VatValidation` Evidence on the
/// VAT identifier.
class ViesEnricherTest {

    private static final SchemeUri VAT = new SchemeUri("urn:bdi:legal-id:vat");

    private final StubViesClient vies = new StubViesClient();
    private final RecordingRequestWriter requestWriter = new RecordingRequestWriter();
    private final RecordingEvidenceWriter evidenceWriter = new RecordingEvidenceWriter();

    private ViesEnricher enricherWithRequester() {
        return new ViesEnricher(vies, Optional.of("BE"), Optional.of("0987654321"), 3, Duration.ZERO, requestWriter,
                evidenceWriter);
    }

    private ViesEnricher enricherWithoutRequester() {
        return retrying(vies);
    }

    /// The step with the production attempt count but no pause, so a retrying test does not sleep.
    private ViesEnricher retrying(ViesClient client) {
        return new ViesEnricher(client, Optional.empty(), Optional.empty(), 3, Duration.ZERO, requestWriter,
                evidenceWriter);
    }

    private static CheckVatResponse fault(String code) {
        return new CheckVatResponse(null, null, null, false, List.of(new CheckVatResponse.ErrorWrapper(code, code)));
    }

    @Test
    void enrich_validVat_landsValidVerdictWithNameAndConsultationNumber() {
        var request = requestWith("BE", "BE0439291125");

        var result = enricherWithRequester().enrich(EnrichmentView.of(request));

        assertThat(vies.invocations()).isEqualTo(1);
        // The oracle derives no identifier: the sole fact is the VAT verdict — a DerivedIdentifier/RegisterFacts cannot
        // even be expressed now that the step is an EnrichmentStep<VatValidity>, so only the count is asserted.
        assertThat(result.facts()).singleElement().satisfies(verdict -> {
            assertThat(verdict.source()).isEqualTo(new IdentifierUri(VAT, "BE0439291125"));
            assertThat(verdict.valid()).isTrue();
            assertThat(verdict.name()).isEqualTo(StubViesClient.VALID_NAME);
            assertThat(verdict.consultationNumber()).isEqualTo(StubViesClient.CONSULTATION_NUMBER);
        });
    }

    /// No requester VAT configured: VIES issues no consultation number, so the verdict carries none.
    @Test
    void enrich_validVat_noRequesterConfigured_hasNoConsultationNumber() {
        var request = requestWith("BE", "BE0439291125");

        var result = enricherWithoutRequester().enrich(EnrichmentView.of(request));

        assertThat(result.facts().getFirst().consultationNumber()).isNull();
    }

    @Test
    void enrich_invalidVat_landsInvalidVerdict() {
        var request = requestWith("NL", "NL" + StubViesClient.INVALID_NUMBER);

        var result = enricherWithoutRequester().enrich(EnrichmentView.of(request));

        assertThat(result.facts().getFirst().valid()).isFalse();
    }

    /// The load-bearing VIES quirk: a fault comes back as **HTTP 200** with the failure in the body (`actionSucceed =
    /// false` / `errorWrappers`). The enricher must inspect the body, not the status, and turn a fault into its own
    /// thrown failure — never mistake it for an invalid VAT.
    @Test
    void enrich_http200FaultBody_throwsSoOnlyThisEnricherFails() {
        var request = requestWith("BE", "BE" + StubViesClient.MS_UNAVAILABLE_NUMBER);
        assertThatThrownBy(() -> enricherWithoutRequester().enrich(EnrichmentView.of(request)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("vies-ms-unavailable");
        assertThat(vies.invocations()).isEqualTo(3);
    }

    @Test
    void enrich_transientBusyFault_retriesAndSucceeds() {
        var callCount = new AtomicInteger();
        ViesClient dynamicClient = req -> {
            if (callCount.incrementAndGet() < 3) {
                return new CheckVatResponse(null, null, null, false,
                        List.of(new CheckVatResponse.ErrorWrapper("MS_MAX_CONCURRENT_REQ", "Max concurrent")));
            }
            return StubViesClient.valid(null);
        };
        var enricher = retrying(dynamicClient);
        var request = requestWith("BE", "BE0439291125");

        var result = enricher.enrich(EnrichmentView.of(request));

        assertThat(callCount.get()).isEqualTo(3);
        assertThat(result.facts()).singleElement().satisfies(v -> assertThat(v.valid()).isTrue());
    }

    @Test
    void enrich_timeoutException_retriesAndSanitizesMessage() {
        var callCount = new AtomicInteger();
        ViesClient dynamicClient = req -> {
            callCount.incrementAndGet();
            throw new jakarta.ws.rs.ProcessingException(
                    "The timeout period of 5000ms has been exceeded while executing POST /check-vat-number for server ec.europa.eu:443");
        };
        var enricher = retrying(dynamicClient);
        var request = requestWith("BE", "BE0439291125");

        assertThatThrownBy(() -> enricher.enrich(EnrichmentView.of(request))).isInstanceOf(IllegalStateException.class)
                .hasMessage("vies-timeout");
        assertThat(callCount.get()).isEqualTo(3);
    }

    /// A payload the client cannot serialize is a bug on our side, not VIES being down: no retry, no "unavailable".
    @Test
    void enrich_clientSideProcessingException_failsImmediatelyAsUnexpected() {
        var callCount = new AtomicInteger();
        ViesClient dynamicClient = req -> {
            callCount.incrementAndGet();
            throw new jakarta.ws.rs.ProcessingException("Failed to serialize request payload");
        };
        var request = requestWith("BE", "BE0439291125");

        assertThatThrownBy(() -> retrying(dynamicClient).enrich(EnrichmentView.of(request)))
                .hasMessage("vies-unexpected-error");
        assertThat(callCount.get()).isEqualTo(1);
    }

    @Test
    void enrich_connectionRefused_retriesAsServiceUnavailable() {
        var callCount = new AtomicInteger();
        ViesClient dynamicClient = req -> {
            callCount.incrementAndGet();
            throw new jakarta.ws.rs.ProcessingException(new java.net.ConnectException("Connection refused"));
        };
        var request = requestWith("BE", "BE0439291125");

        assertThatThrownBy(() -> retrying(dynamicClient).enrich(EnrichmentView.of(request)))
                .hasMessage("vies-service-unavailable");
        assertThat(callCount.get()).isEqualTo(3);
    }

    /// A certificate our truststore rejects is an IOException too, but it repeats on every call: no retry and no
    /// "unavailable", even when wrapped in a plain IOException.
    @Test
    void enrich_tlsHandshakeFailure_failsImmediatelyAsUnexpected() {
        var callCount = new AtomicInteger();
        ViesClient dynamicClient = req -> {
            callCount.incrementAndGet();
            throw new jakarta.ws.rs.ProcessingException(new java.io.IOException(
                    new javax.net.ssl.SSLHandshakeException("PKIX path building failed")));
        };
        var request = requestWith("BE", "BE0439291125");

        assertThatThrownBy(() -> retrying(dynamicClient).enrich(EnrichmentView.of(request)))
                .hasMessage("vies-unexpected-error");
        assertThat(callCount.get()).isEqualTo(1);
    }

    /// A body the client cannot decode is not an outage, whichever library reports it.
    @Test
    void enrich_undecodableBody_failsImmediatelyAsUnexpected() {
        var callCount = new AtomicInteger();
        ViesClient dynamicClient = req -> {
            callCount.incrementAndGet();
            throw new jakarta.ws.rs.ProcessingException(new io.vertx.core.json.DecodeException("Failed to decode"));
        };
        var request = requestWith("BE", "BE0439291125");

        assertThatThrownBy(() -> retrying(dynamicClient).enrich(EnrichmentView.of(request)))
                .hasMessage("vies-unexpected-error");
        assertThat(callCount.get()).isEqualTo(1);
    }

    /// Netty reports a connect timeout as a ConnectException saying "connection timed out", deep in the cause chain.
    @Test
    void enrich_connectTimeoutInCauseChain_isATimeout() {
        ViesClient dynamicClient = req -> {
            throw new jakarta.ws.rs.ProcessingException(new RuntimeException(
                    new java.net.ConnectException("connection timed out: ec.europa.eu/147.67.210.45:443")));
        };
        var request = requestWith("BE", "BE0439291125");

        assertThatThrownBy(() -> retrying(dynamicClient).enrich(EnrichmentView.of(request))).hasMessage("vies-timeout");
    }

    @Test
    void enrich_unknownFault_failsImmediatelyWithoutRetry() {
        var callCount = new AtomicInteger();
        ViesClient dynamicClient = req -> {
            callCount.incrementAndGet();
            return new CheckVatResponse(null, null, null, false,
                    List.of(new CheckVatResponse.ErrorWrapper("IP_BLOCKED", "IP is blocked")));
        };
        var enricher = retrying(dynamicClient);
        var request = requestWith("BE", "BE0439291125");

        assertThatThrownBy(() -> enricher.enrich(EnrichmentView.of(request))).isInstanceOf(IllegalStateException.class)
                .hasMessage("vies-fault-ip-blocked");
        assertThat(callCount.get()).isEqualTo(1);
    }

    @Test
    void enrich_nonRetriableHttpStatus_failsImmediatelyWithoutRetry() {
        var callCount = new AtomicInteger();
        ViesClient dynamicClient = req -> {
            callCount.incrementAndGet();
            throw new jakarta.ws.rs.WebApplicationException(
                    jakarta.ws.rs.core.Response.status(jakarta.ws.rs.core.Response.Status.INTERNAL_SERVER_ERROR)
                            .build());
        };
        var enricher = retrying(dynamicClient);
        var request = requestWith("BE", "BE0439291125");

        assertThatThrownBy(() -> enricher.enrich(EnrichmentView.of(request))).isInstanceOf(IllegalStateException.class)
                .hasMessage("vies-http-500");
        assertThat(callCount.get()).isEqualTo(1);
    }

    /// A retried 503 reports the same code as VIES's own SERVICE_UNAVAILABLE fault, not the HTTP status.
    @Test
    void enrich_retriableHttpStatus503_retriesMaxAttempts() {
        var callCount = new AtomicInteger();
        ViesClient dynamicClient = req -> {
            callCount.incrementAndGet();
            throw new jakarta.ws.rs.WebApplicationException(
                    jakarta.ws.rs.core.Response.status(jakarta.ws.rs.core.Response.Status.SERVICE_UNAVAILABLE).build());
        };
        var enricher = retrying(dynamicClient);
        var request = requestWith("BE", "BE0439291125");

        assertThatThrownBy(() -> enricher.enrich(EnrichmentView.of(request))).isInstanceOf(IllegalStateException.class)
                .hasMessage("vies-service-unavailable");
        assertThat(callCount.get()).isEqualTo(3);
    }

    /// An unexpected exception is a bug or a misconfigured client, not a VIES outage: no retry, and a reason that does
    /// not claim VIES is down. The client's own text stays out of the reason.
    @Test
    void enrich_unexpectedRuntimeException_failsImmediatelyWithoutTechnicalText() {
        var callCount = new AtomicInteger();
        ViesClient dynamicClient = req -> {
            callCount.incrementAndGet();
            throw new IllegalStateException("Client is closed: http://internal-host:8080");
        };
        var request = requestWith("BE", "BE0439291125");

        assertThatThrownBy(() -> retrying(dynamicClient).enrich(EnrichmentView.of(request)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("vies-unexpected-error");
        assertThat(callCount.get()).isEqualTo(1);
    }

    /// The reason is the failure that ended the retries, not one an earlier attempt left behind.
    @Test
    void enrich_busyThenTimeouts_reportsTheLastFailure() {
        var callCount = new AtomicInteger();
        ViesClient dynamicClient = req -> {
            if (callCount.incrementAndGet() == 1) {
                return fault("SERVER_BUSY");
            }
            throw new jakarta.ws.rs.ProcessingException("timeout", new java.net.SocketTimeoutException());
        };
        var request = requestWith("BE", "BE0439291125");

        assertThatThrownBy(() -> retrying(dynamicClient).enrich(EnrichmentView.of(request))).hasMessage("vies-timeout");
        assertThat(callCount.get()).isEqualTo(3);
    }

    /// The step's time budget caps the retries: with no time left, a transient failure fails after one call.
    @Test
    void enrich_noTimeBudgetLeft_doesNotRetry() {
        var callCount = new AtomicInteger();
        ViesClient dynamicClient = req -> {
            callCount.incrementAndGet();
            return fault("MS_MAX_CONCURRENT_REQ");
        };
        var request = requestWith("BE", "BE0439291125");

        assertThatThrownBy(() -> retrying(dynamicClient).enrich(EnrichmentView.of(request), Duration.ZERO))
                .hasMessage("vies-service-busy");
        assertThat(callCount.get()).isEqualTo(1);
    }

    /// A retry whose call would not finish in what is left of the budget, judged by the last call, is not started.
    @Test
    void enrich_retryThatWouldOverrunTheBudget_isNotStarted() {
        var callCount = new AtomicInteger();
        ViesClient slowBusyClient = req -> {
            callCount.incrementAndGet();
            try {
                Thread.sleep(120);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            return fault("SERVER_BUSY");
        };
        var request = requestWith("BE", "BE0439291125");

        assertThatThrownBy(() -> retrying(slowBusyClient).enrich(EnrichmentView.of(request), Duration.ofMillis(200)))
                .hasMessage("vies-service-busy");
        assertThat(callCount.get()).isEqualTo(1);
    }

    /// A VAT number reached after the budget is spent is left for the next pass, keeping the verdicts in hand.
    @Test
    void enrich_budgetSpentBeforeTheNextVatNumber_returnsTheVerdictsSoFar() {
        var request = requestWith("BE", "BE" + StubViesClient.VALID_NUMBER, "NL" + StubViesClient.INVALID_NUMBER);

        var result = enricherWithoutRequester().enrich(EnrichmentView.of(request), Duration.ZERO);

        assertThat(vies.invocations()).isEqualTo(1);
        assertThat(result.facts()).extracting(VatValidity::source)
                .containsExactly(new IdentifierUri(VAT, "BE" + StubViesClient.VALID_NUMBER));
    }

    @Test
    void masked_hidesAllButTheCountryCodeAndLastThreeCharacters() {
        assertThat(ViesEnricher.masked("NL123456789B01")).isEqualTo("NL*********B01");
        assertThat(ViesEnricher.masked("BE12")).isEqualTo("BE***");
    }

    @Test
    void enrich_invalidInputFault_failsImmediatelyWithoutRetry() {
        var callCount = new AtomicInteger();
        ViesClient dynamicClient = req -> {
            callCount.incrementAndGet();
            return new CheckVatResponse(null, null, null, false,
                    List.of(new CheckVatResponse.ErrorWrapper("INVALID_INPUT", "Invalid input")));
        };
        var enricher = retrying(dynamicClient);
        var request = requestWith("BE", "BE999");

        assertThatThrownBy(() -> enricher.enrich(EnrichmentView.of(request))).isInstanceOf(IllegalStateException.class)
                .hasMessage("vies-invalid-input");
        assertThat(callCount.get()).isEqualTo(1);
    }

    /// A fault body arriving as `actionSucceed = false` even without a country-coded magic number is still a fault, not
    /// a silent invalid verdict — the explicit HTTP-200-error-body case.
    @Test
    void enrich_actionSucceedFalseBody_isTreatedAsFaultNotInvalid() {
        vies.respondWith("0439291125", new CheckVatResponse(null, null, null, false, List.of()));
        var request = requestWith("BE", "BE0439291125");

        assertThatThrownBy(() -> enricherWithoutRequester().enrich(EnrichmentView.of(request)))
                .isInstanceOf(IllegalStateException.class);
    }

    /// COMP-267: every VAT source is validated, in request order — N numbers yield N verdicts and N VIES calls, the
    /// deliberate TDR-CORE-0008 A2 relaxation. Narrowing to one company is a downstream guard's job.
    @Test
    void enrich_multipleVatIdentifiers_landsOneVerdictPerSourceInOrder() {
        var request = requestWith("BE", "BE" + StubViesClient.VALID_NUMBER, "NL" + StubViesClient.INVALID_NUMBER);

        var result = enricherWithoutRequester().enrich(EnrichmentView.of(request));

        assertThat(vies.invocations()).isEqualTo(2);
        assertThat(result.facts()).extracting(VatValidity::source).containsExactly(
                new IdentifierUri(VAT, "BE" + StubViesClient.VALID_NUMBER),
                new IdentifierUri(VAT, "NL" + StubViesClient.INVALID_NUMBER));
        assertThat(result.facts()).extracting(VatValidity::valid).containsExactly(true, false);
    }

    /// COMP-267: a VIES fault on ANY of the numbers still fails the whole enricher (COMP-192 isolation preserved),
    /// never a partial result.
    @Test
    void enrich_faultOnOneVat_failsTheWholeEnricher() {
        var request = requestWith("BE", "BE" + StubViesClient.VALID_NUMBER,
                "BE" + StubViesClient.MS_UNAVAILABLE_NUMBER);

        assertThatThrownBy(() -> enricherWithoutRequester().enrich(EnrichmentView.of(request)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("vies-ms-unavailable");
    }

    @Test
    void enrich_noVatIdentifier_isNothingToRunWithoutCalling() {
        var request = requestWithScheme("BE", new SchemeUri("urn:bdi:legal-id:euid"), "BE0439291125");

        var result = enricherWithoutRequester().enrich(EnrichmentView.of(request));

        assertThat(result.isEmpty()).isTrue();
        assertThat(vies.invocations()).isZero();
    }

    /// COMP-308 write-back: a VALID verdict lands as append-only `Approved` `VatValidation` Evidence on the VAT
    /// identifier, its `reason` carrying the VIES summary line (name + consultation number).
    @Test
    void write_validVerdict_appendsApprovedVatValidationEvidenceWithReason() {
        var enricher = enricherWithRequester();
        var request = requestWith("BE", "BE0439291125");
        var result = enricher.enrich(EnrichmentView.of(request));

        enricher.write(result.facts(), request);

        assertThat(evidenceWriter.appended).singleElement().satisfies(evidence -> {
            assertThat(evidence.type()).isEqualTo(EvidenceTypes.VAT_VALIDATION);
            assertThat(evidence.source()).isEqualTo(Evidence.Source.Automatic);
            assertThat(evidence.validationStatus()).isEqualTo(Evidence.Status.Approved);
            assertThat(evidence.reason()).contains("VIES: valid").contains("name=" + StubViesClient.VALID_NAME)
                    .contains("consultation=" + StubViesClient.CONSULTATION_NUMBER);
        });
    }

    /// COMP-308 write-back: an INVALID verdict lands as append-only `Rejected` `VatValidation` Evidence — the validity
    /// *is* the Evidence status, a discrepancy the offline `register.vat-valid` check judges from.
    @Test
    void write_invalidVerdict_appendsRejectedVatValidationEvidence() {
        var enricher = enricherWithoutRequester();
        var request = requestWith("NL", "NL" + StubViesClient.INVALID_NUMBER);
        var result = enricher.enrich(EnrichmentView.of(request));

        enricher.write(result.facts(), request);

        assertThat(evidenceWriter.appended).singleElement().satisfies(evidence -> {
            assertThat(evidence.type()).isEqualTo(EvidenceTypes.VAT_VALIDATION);
            assertThat(evidence.validationStatus()).isEqualTo(Evidence.Status.Rejected);
            assertThat(evidence.reason()).contains("VIES: invalid");
        });
    }

    private static OnboardingRequest requestWith(String country, String... vatValues) {
        var request = new OnboardingRequest();
        request.intakeCountry = country;
        for (var vatValue : vatValues) {
            var identifier = new LegalEntityIdentifier();
            identifier.identifierUri = new IdentifierUri(VAT, vatValue);
            identifier.validationStatus = AttributeWithEvidence.Status.Pending;
            request.addIdentifier(identifier);
        }
        return request;
    }

    private static OnboardingRequest requestWithScheme(String country, SchemeUri scheme, String value) {
        var request = new OnboardingRequest();
        request.intakeCountry = country;
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(scheme, value);
        identifier.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(identifier);
        return request;
    }
}
