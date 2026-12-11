package org.bdinetwork.marketplace.asr.vies;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;

import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// OPTIONAL live smoke against the real EU VIES **test service** — **skip-gated**: runs only with
/// `-Dvies.live.smoke=true`, never in the default suite. VIES is keyless but fair-use throttled, so CI must stay off it;
/// this test exists for a human to verify the wire contract still matches [CheckVatRequest]/[CheckVatResponse].
///
/// Uses the VIES test-service magic numbers (`100` = valid, `200` = invalid) so no real member-state register is hit.
/// The endpoint path and request/response field shapes are confirmed by the offline research capture in
/// `docs/ai/research/vies-api-research.md` (and WSDLs under `docs/ai/research/vies/`), which serves as the reference for
/// the wire contract.
@Tag("live-smoke")
@EnabledIfSystemProperty(named = "vies.live.smoke", matches = "true", disabledReason = "Live VIES smoke runs only on explicit demand (-Dvies.live.smoke=true): keyless, fair-use throttled — CI must never hit it")
class ViesLiveSmokeIT {

    /// The VIES REST **test** service that answers the magic numbers without touching a member-state register. Override
    /// with `-Dvies.live.smoke.url=...` if the published path has moved.
    private static final String TEST_SERVICE = System.getProperty("vies.live.smoke.url",
            ViesClient.TEST_SERVICE_URL);

    @Test
    void liveCheck_magicValidNumber_isValid() throws Exception {
        var mapper = new ObjectMapper();
        var body = mapper.writeValueAsString(new CheckVatRequest("BE", "100", null, null));
        try (var http = HttpClient.newHttpClient()) {
            var response = http.send(HttpRequest.newBuilder(URI.create(TEST_SERVICE))
                    .header("Content-Type", "application/json").header("Accept", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());

            assertThat(response.statusCode()).isEqualTo(200);
            var parsed = mapper.readValue(response.body(), CheckVatResponse.class);
            assertThat(parsed.isFault()).as("magic 100 must not be a service fault").isFalse();
            assertThat(parsed.isValid()).as("magic 100 must validate").isTrue();
        }
    }
}
