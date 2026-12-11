package org.bdinetwork.marketplace.asr.vies;

import java.net.URI;
import java.util.Map;

import jakarta.inject.Inject;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.equalTo;
import static com.github.tomakehurst.wiremock.client.WireMock.equalToJson;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.rest.client.reactive.QuarkusRestClientBuilder;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;

/// Verifies that under the `%dev` profile, the VIES REST client endpoint URL resolves to the verified test-service path
/// (`.../check-vat-test-service`), rather than the 404ing `/test-service/check-vat-number` (COMP-199).
@QuarkusTest
@TestProfile(ViesClientDevProfileTest.DevProfile.class)
class ViesClientDevProfileTest {

    public static class DevProfile implements QuarkusTestProfile {
        @Override
        public String getConfigProfile() {
            return "dev";
        }

        /// This test only cares how the `%dev` profile resolves `quarkus.rest-client.vies-api.url` — it never touches
        /// Keycloak, OIDC or HTTP. But activating `%dev` wholesale also pulls in every OTHER fixed-port default meant
        /// for a local interactive `quarkus:dev` session: `%dev.quarkus.keycloak.devservices.port=8888`, and the plain
        /// `quarkus.http.test-port`/`quarkus.management.test-port` defaults (business 8081, management 9000). The
        /// `%test.quarkus.http.test-port=0`/`%test.quarkus.management.test-port=0` OS-assigned overrides (COMP-434) do
        /// not apply once the profile is `dev` instead of `test`. Without these overrides every run raced a real
        /// `quarkus:dev` session, or a second concurrent test run, for those same ports and lost with a
        /// `ContainerLaunchException`/`QuarkusBindException`. Overriding them off/to OS-assigned here mirrors the
        /// `%test`-profile defaults this test bypasses by asking for `%dev` instead.
        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of(
                    "quarkus.keycloak.devservices.enabled", "false",
                    "quarkus.oidc.tenant-enabled", "false",
                    "quarkus.http.test-port", "0",
                    "quarkus.management.test-port", "0");
        }
    }

    @Inject
    @ConfigProperty(name = "quarkus.rest-client.vies-api.url")
    String viesApiUrl;

    private WireMockServer wireMock;
    private ViesClient client;

    @BeforeEach
    void startStubServerAndClient() {
        wireMock = new WireMockServer(WireMockConfiguration.options().dynamicPort());
        wireMock.start();
        client = QuarkusRestClientBuilder.newBuilder()
                .baseUri(URI.create(wireMock.baseUrl() + "/check-vat-test-service"))
                .build(ViesClient.class);
    }

    @AfterEach
    void stopStubServer() {
        wireMock.stop();
    }

    @Test
    void devProfile_resolvesToTestServiceEndpoint() {
        assertThat(viesApiUrl).isEqualTo(ViesClient.TEST_SERVICE_URL);
    }

    @Test
    void devProfile_clientCanCallTestServiceEndpoint() {
        wireMock.stubFor(post(urlEqualTo("/check-vat-test-service"))
                .withHeader("Content-Type", equalTo("application/json"))
                .withHeader("Accept", equalTo("application/json"))
                .withRequestBody(equalToJson("""
                        {
                          "countryCode": "BE",
                          "vatNumber": "100",
                          "requesterMemberStateCode": null,
                          "requesterNumber": null
                        }
                        """))
                .willReturn(aResponse().withStatus(200)
                        .withHeader("Content-Type", "application/json")
                        .withBody("""
                                {
                                  "countryCode": "BE",
                                  "vatNumber": "100",
                                  "requestDate": "2026-09-14",
                                  "valid": true,
                                  "name": "DEV TEST TRADER"
                                }
                                """)));

        var response = client.checkVatNumber(new CheckVatRequest("BE", "100", null, null));

        assertThat(response.isValid()).isTrue();
        assertThat(response.name()).isEqualTo("DEV TEST TRADER");
        wireMock.verify(postRequestedFor(urlEqualTo("/check-vat-test-service")));
    }
}
