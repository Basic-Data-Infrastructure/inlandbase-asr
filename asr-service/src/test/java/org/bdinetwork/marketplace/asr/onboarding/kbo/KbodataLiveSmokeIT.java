package org.bdinetwork.marketplace.asr.onboarding.kbo;

import java.net.URI;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.rest.client.reactive.QuarkusRestClientBuilder;
import io.quarkus.test.junit.QuarkusTest;

/// OPTIONAL live smoke against the real kbodata.app — **skip-gated**: runs only with `-Dkbodata.live.smoke=true`, never
/// in the default suite, mirroring [CbeLiveSmokeIT]. The channel needs a kbodata.app account token, so CI can never
/// touch it; this test exists for a human holding one to verify the wire contract still maps into
/// [EnterpriseSnapshot]. Nothing secret is committed: the token comes from an environment variable, the other inputs
/// from system properties.
///
/// - `kbodata.live.smoke.base-url` — defaults to production `https://api.kbodata.app/v2/`; the sandbox
///   `https://api.kbodata.io/v2/` is the alternative and answers in a different shape, so a sandbox run is not evidence
///   about production
/// - `KBODATA_LIVE_SMOKE_TOKEN` (environment variable) — the Bearer token for that base URL. Not a `-D` property:
///   surefire and failsafe copy every system property into each XML report, so a `-D` token would land in plain text in
///   `target/*-reports`
/// - `kbodata.live.smoke.enterprise-number` — a real enterprise number the account may query (defaults to 0439291125,
///   Contargo Road Logistics Belgium)
///
/// Run: `KBODATA_LIVE_SMOKE_TOKEN=… ./mvnw -Plive-smoke verify -Dkbodata.live.smoke=true` (the profile's tag selection
/// already narrows failsafe to the live-smoke classes; without the property this one is reported skipped)
///
/// The Bearer token is fed through the same `cbe.kbodata.authorization` derived-property mechanism [KbodataApi] uses in
/// production (via a system property, MicroProfile Config's own highest-ordinal source) rather than a bespoke test-only
/// filter, so this exercises the real header-composition path end to end. The test restores that property when it ends,
/// so later tests in the JVM and the test reports never see the token. The client is built with
/// [QuarkusRestClientBuilder] rather than injected, because every `@QuarkusTest` installs a global stub for
/// [CbePublicSearchClient] that would substitute the very adapter a *live* smoke must exercise. `@QuarkusTest` is
/// required because the reactive REST client only builds inside a running ArC context; the class-level
/// `@EnabledIfSystemProperty` still keeps Quarkus from booting when the smoke is disabled, as in [GleifLiveSmokeIT].
@QuarkusTest
@Tag("live-smoke")
@EnabledIfSystemProperty(named = "kbodata.live.smoke", matches = "true", disabledReason = "Live kbodata.app smoke runs only on explicit demand (-Dkbodata.live.smoke=true): needs an account token")
class KbodataLiveSmokeIT {

    private static final String PRODUCTION_BASE_URL = "https://api.kbodata.app/v2/";
    private static final String TOKEN_VARIABLE = "KBODATA_LIVE_SMOKE_TOKEN";
    private static final String AUTHORIZATION_PROPERTY = "cbe.kbodata.authorization";

    @Test
    void liveReadEnterprise_mapsNameAndAddressIntoSnapshot() {
        var baseUrl = System.getProperty("kbodata.live.smoke.base-url", PRODUCTION_BASE_URL);
        var token = System.getenv().getOrDefault(TOKEN_VARIABLE, "");
        assertThat(token).as("the Bearer token in the environment variable " + TOKEN_VARIABLE).isNotBlank();
        var number = System.getProperty("kbodata.live.smoke.enterprise-number", "0439291125");

        var previous = System.getProperty(AUTHORIZATION_PROPERTY);
        System.setProperty(AUTHORIZATION_PROPERTY, "Bearer " + token);
        EnterpriseSnapshot snapshot;
        try {
            var api = QuarkusRestClientBuilder.newBuilder().baseUri(URI.create(baseUrl)).build(KbodataApi.class);
            snapshot = new KbodataCbeClient(api).readEnterprise(number).orElseThrow();
        } finally {
            if (previous == null) {
                System.clearProperty(AUTHORIZATION_PROPERTY);
            } else {
                System.setProperty(AUTHORIZATION_PROPERTY, previous);
            }
        }

        assertThat(snapshot.enterpriseNumber()).isEqualTo(KbodataCbeClient.bareNumber(number));
        assertThat(snapshot.denominations()).filteredOn(denomination -> "001".equals(denomination.typeCode()))
                .isNotEmpty().allSatisfy(denomination -> assertThat(denomination.value()).isNotBlank());
        assertThat(snapshot.addressLine()).isNotBlank();
    }
}
