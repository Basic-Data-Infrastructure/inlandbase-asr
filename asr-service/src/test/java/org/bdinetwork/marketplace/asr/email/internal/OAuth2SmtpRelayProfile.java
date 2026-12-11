package org.bdinetwork.marketplace.asr.email.internal;

import java.util.List;
import java.util.Map;

import org.jspecify.annotations.Nullable;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.client.ResponseDefinitionBuilder;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;
import com.github.tomakehurst.wiremock.stubbing.Scenario;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;

import io.quarkus.test.common.QuarkusTestResourceLifecycleManager;
import io.quarkus.test.junit.QuarkusTestProfile;

/// Profile for [OAuth2SmtpTransportIT]: configures `asr.mail.oauth2.*` against a WireMock token endpoint and a
/// [FakeXOAuth2SmtpRelay], so the register's mail takes the OAuth2 relay instead of the mocked Quarkus Mailer.
public class OAuth2SmtpRelayProfile implements QuarkusTestProfile {

    static final String TOKEN_PATH = "/tenant-id/oauth2/v2.0/token";
    static final String MAILBOX = "noreply@relay.test";
    static final String CLIENT_ID = "relay-client";
    static final String CLIENT_SECRET = "relay-secret";

    /// The first token issued: it is inside the transport's expiry margin, so the next sign-in must fetch another.
    static final String EXPIRING_TOKEN = "expiring-token";

    /// Every later token: valid for an hour.
    static final String LASTING_TOKEN = "lasting-token";

    @Override
    public List<TestResourceEntry> testResources() {
        return List.of(new TestResourceEntry(RelayLifecycle.class));
    }

    /// Starts the token endpoint and the relay before the application boots and feeds their addresses into the
    /// `asr.mail.oauth2.*` keys.
    public static class RelayLifecycle implements QuarkusTestResourceLifecycleManager {

        private static final String TOKENS = "tokens";
        private static final String ISSUED_ONCE = "issued-once";

        private static volatile @Nullable WireMockServer tokenEndpoint;
        private static volatile @Nullable FakeXOAuth2SmtpRelay relay;

        static WireMockServer tokenEndpoint() {
            return running(tokenEndpoint, "token endpoint");
        }

        static FakeXOAuth2SmtpRelay relay() {
            return running(relay, "SMTP relay");
        }

        private static <T> T running(@Nullable T resource, String name) {
            if (resource == null) {
                throw new IllegalStateException("The fake " + name + " is not running");
            }
            return resource;
        }

        @Override
        public Map<String, String> start() {
            var startedEndpoint = new WireMockServer(WireMockConfiguration.options().dynamicPort());
            startedEndpoint.start();
            startedEndpoint.stubFor(post(urlPathEqualTo(TOKEN_PATH)).inScenario(TOKENS)
                    .whenScenarioStateIs(Scenario.STARTED).willSetStateTo(ISSUED_ONCE)
                    .willReturn(token(EXPIRING_TOKEN, 30)));
            startedEndpoint.stubFor(post(urlPathEqualTo(TOKEN_PATH)).inScenario(TOKENS)
                    .whenScenarioStateIs(ISSUED_ONCE).willReturn(token(LASTING_TOKEN, 3600)));
            tokenEndpoint = startedEndpoint;
            var startedRelay = new FakeXOAuth2SmtpRelay();
            relay = startedRelay;
            return Map.of(
                    "asr.mail.oauth2.token-url", startedEndpoint.baseUrl() + TOKEN_PATH,
                    "asr.mail.oauth2.client-id", CLIENT_ID,
                    "asr.mail.oauth2.client-secret", CLIENT_SECRET,
                    "asr.mail.oauth2.user", MAILBOX,
                    "asr.mail.oauth2.host", "127.0.0.1",
                    "asr.mail.oauth2.port", String.valueOf(startedRelay.port()),
                    "asr.mail.oauth2.start-tls", "false");
        }

        private static ResponseDefinitionBuilder token(String accessToken, int expiresInSeconds) {
            return aResponse().withHeader("Content-Type", "application/json").withBody("""
                    {"token_type": "Bearer", "expires_in": %d, "access_token": "%s"}
                    """.formatted(expiresInSeconds, accessToken));
        }

        @Override
        public void stop() {
            var runningEndpoint = tokenEndpoint;
            if (runningEndpoint != null) {
                runningEndpoint.stop();
                tokenEndpoint = null;
            }
            var runningRelay = relay;
            if (runningRelay != null) {
                runningRelay.close();
                relay = null;
            }
        }
    }
}
