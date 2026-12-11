package org.bdinetwork.marketplace.asr.onboarding.gleif;

import java.net.URI;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.rest.client.reactive.QuarkusRestClientBuilder;
import io.quarkus.test.junit.QuarkusTest;

/// OPTIONAL live smoke against the real GLEIF production API (there is no sandbox) — **skip-gated**: runs only with
/// `-Dgleif.live.smoke=true`, never in the default suite. GLEIF is keyless but throttles (429s under load, fair-use), so
/// CI must stay off it; this test exists for a human to verify the wire contract still matches [LeiRecords] (GLEIF
/// publishes no OpenAPI — the captured sample in `docs/ai/research/gleif/` is the only offline shape).
///
/// Drives the real [GleifLeiClient] MicroProfile REST client (COMP-204) rather than a hand-rolled `HttpClient` +
/// `ObjectMapper`, so a wire-shape drift shows up as a client/deserialisation failure, not just an HTTP status. Built
/// explicitly via [QuarkusRestClientBuilder] instead of `@Inject @RestClient`: every `@QuarkusTest` installs
/// `StubGleifLeiClient` as a global `@Mock` alternative for [GleifEnricher]'s tests, which would substitute this very
/// bean and defeat the point of a *live* smoke. `@QuarkusTest` is required here — Quarkus's reactive REST client can
/// only be built within a running ArC (CDI) context — but the class-level `@EnabledIfSystemProperty` gate still stops
/// JUnit from starting that Quarkus application at all when the smoke is disabled (the default), so the default suite
/// pays no extra boot cost for this file.
///
/// Anchor: ING Bank's KVK number `33031431` (RA000463), the research doc's stable reference — a bank keeps its LEI.
@QuarkusTest
@Tag("live-smoke")
@EnabledIfSystemProperty(named = "gleif.live.smoke", matches = "true", disabledReason = "Live GLEIF smoke runs only on explicit demand (-Dgleif.live.smoke=true): keyless production API, fair-use throttled, no sandbox")
class GleifLiveSmokeIT {

    @Test
    void liveLookup_ingByKvkNumber_returnsIssuedLei() {
        var client = QuarkusRestClientBuilder.newBuilder().baseUri(URI.create(GleifLeiClient.PRODUCTION_BASE_URL))
                .build(GleifLeiClient.class);

        var records = client.byRegisterNumber("RA000463", "33031431");

        assertThat(records.firstLei()).hasValueSatisfying(found -> {
            assertThat(found.lei()).hasSize(20);
            assertThat(found.registrationStatus()).isNotEqualTo("UNKNOWN");
        });
    }
}
