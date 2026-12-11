package org.bdinetwork.marketplace.asr.vies;

import java.net.URI;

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

/// Exercises the [ViesClient] MicroProfile REST client's wiring against a WireMock stub server and verifies
/// default/production URL resolution.
@QuarkusTest
class ViesClientWireMockTest {

    @Inject
    @ConfigProperty(name = "quarkus.rest-client.vies-api.url")
    String configuredViesApiUrl;

    private WireMockServer wireMock;
    private ViesClient client;

    @BeforeEach
    void startStubServerAndClient() {
        wireMock = new WireMockServer(WireMockConfiguration.options().dynamicPort());
        wireMock.start();
        client = QuarkusRestClientBuilder.newBuilder().baseUri(URI.create(wireMock.baseUrl() + "/check-vat-number"))
                .build(ViesClient.class);
    }

    @AfterEach
    void stopStubServer() {
        wireMock.stop();
    }

    @Test
    void checkVatNumber_sendsPostRequestToConfiguredEndpoint() {
        wireMock.stubFor(post(urlEqualTo("/check-vat-number"))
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
                                  "name": "TEST TRADER",
                                  "address": "TEST ADDRESS"
                                }
                                """)));

        var response = client.checkVatNumber(new CheckVatRequest("BE", "100", null, null));

        assertThat(response.isValid()).isTrue();
        assertThat(response.name()).isEqualTo("TEST TRADER");
        wireMock.verify(postRequestedFor(urlEqualTo("/check-vat-number")));
    }

    /// Guards against a config edit silently altering production traffic: Quarkus resolves
    /// `quarkus.rest-client.vies-api.url` (`${vies.api.base-url}/check-vat-number`) into this injected value at runtime,
    /// which must equal [ViesClient#PRODUCTION_URL].
    @Test
    void configuredUrl_resolvesToProductionConstantByDefault() {
        assertThat(configuredViesApiUrl).isEqualTo(ViesClient.PRODUCTION_URL);
    }
}
