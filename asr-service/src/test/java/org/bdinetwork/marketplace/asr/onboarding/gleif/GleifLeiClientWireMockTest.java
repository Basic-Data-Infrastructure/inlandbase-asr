package org.bdinetwork.marketplace.asr.onboarding.gleif;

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
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.rest.client.reactive.QuarkusRestClientBuilder;
import io.quarkus.test.junit.QuarkusTest;

/// Exercises the [GleifLeiClient] MicroProfile REST client's OWN wiring against a WireMock stub server: the
/// `application/vnd.api+json` `@Produces`/reader path, the bracketed
/// `filter[entity.registeredAt]`/ `filter[entity.registeredAs]` `@QueryParam` encoding, and the configured production
/// base URL — the gap [GleifLiveSmokeIT]'s former hand-rolled `HttpClient` left untested (COMP-204). Runs fully offline
/// (localhost only) in the default suite.
///
/// `@QuarkusTest`, not a plain JUnit test: Quarkus's reactive REST client can only be built "within the context of a
/// Quarkus application with a valid ArC (CDI) context running" (its own runtime's words) —
/// [QuarkusRestClientBuilder] throws `IllegalStateException` otherwise, which is what a plain-JUnit first attempt at
/// this test hit. A `@Mock @RestClient` alternative like `StubGleifLeiClient` substitutes the CDI-managed
/// `@Inject @RestClient` injection point wholesale and would never reach this wiring — so this test still builds the
/// client explicitly via [QuarkusRestClientBuilder] rather than `@Inject`, bypassing the mock the same way the live
/// smoke now does.
@QuarkusTest
class GleifLeiClientWireMockTest {

    @Inject
    @ConfigProperty(name = "quarkus.rest-client.gleif-api.url")
    String configuredGleifApiUrl;

    private WireMockServer wireMock;
    private GleifLeiClient client;

    @BeforeEach
    void startStubServerAndClient() {
        wireMock = new WireMockServer(WireMockConfiguration.options().dynamicPort());
        wireMock.start();
        client = QuarkusRestClientBuilder.newBuilder().baseUri(URI.create(wireMock.baseUrl()))
                .build(GleifLeiClient.class);
    }

    @AfterEach
    void stopStubServer() {
        wireMock.stop();
    }

    @Test
    void byRegisterNumber_sendsJsonApiAcceptHeaderAndBracketedQueryParams() {
        wireMock.stubFor(get(urlPathEqualTo("/lei-records"))
                .withQueryParam("filter[entity.registeredAt]", equalTo("RA000463"))
                .withQueryParam("filter[entity.registeredAs]", equalTo("33031431"))
                .withHeader("Accept", equalTo("application/vnd.api+json")).willReturn(aResponse().withStatus(200)
                        .withHeader("Content-Type", "application/vnd.api+json").withBody(SAMPLE_LEI_RECORD_RESPONSE)));

        var records = client.byRegisterNumber("RA000463", "33031431");

        assertThat(records.firstLei()).hasValueSatisfying(found -> {
            assertThat(found.lei()).isEqualTo("8945002ADMFIHS0BK948");
            assertThat(found.registrationStatus()).isEqualTo("ISSUED");
            assertThat(found.country()).isEqualTo("NL");
            assertThat(found.names()).containsExactly("Hans Groeneveld Beheer BV", "Groeneveld Holding");
        });
        wireMock.verify(getRequestedFor(urlPathEqualTo("/lei-records"))
                .withQueryParam("filter[entity.registeredAt]", equalTo("RA000463"))
                .withQueryParam("filter[entity.registeredAs]", equalTo("33031431")));
    }

    /// Guards against a config edit silently redirecting production traffic: Quarkus resolves
    /// `quarkus.rest-client.gleif-api.url` (`application.properties`'s `${gleif.api.base-url}` indirection) into this
    /// injected value at runtime — the SAME resolution the CDI-managed `@RestClient GleifLeiClient` bean gets — and it
    /// must still equal [GleifLeiClient#PRODUCTION_BASE_URL], the literal [GleifLiveSmokeIT] feeds its
    /// own `RestClientBuilder`.
    @Test
    void configuredBaseUrl_resolvesToGleifLeiClientProductionConstant() {
        assertThat(configuredGleifApiUrl).isEqualTo(GleifLeiClient.PRODUCTION_BASE_URL);
    }

    // language=json
    private static final String SAMPLE_LEI_RECORD_RESPONSE = """
            {
              "data": [
                {
                  "attributes": {
                    "lei": "8945002ADMFIHS0BK948",
                    "registration": {
                      "status": "ISSUED"
                    },
                    "entity": {
                      "legalName": { "name": "Hans Groeneveld Beheer BV", "language": "nl" },
                      "otherNames": [
                        { "name": "Groeneveld Holding", "language": "nl", "type": "TRADING_OR_OPERATING_NAME" }
                      ],
                      "legalAddress": { "country": "NL" },
                      "jurisdiction": "NL"
                    }
                  }
                }
              ]
            }
            """;
}
