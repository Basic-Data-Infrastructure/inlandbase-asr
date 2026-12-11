package org.bdinetwork.asr.onboarding;

import java.io.Closeable;
import java.io.IOException;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.StreamSupport;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.bdinetwork.marketplace.asr.onboarding.kvk.KvkBasisprofielClient;
import org.eclipse.microprofile.rest.client.inject.RestClient;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import io.quarkus.rest.client.reactive.QuarkusRestClientBuilder;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.security.TestSecurity;
import nl.ctn.asr.onboarding.ConditionalEnricherGatesOnProfile;

/// The failed and not-found KvK enrichment run, proven over the wire: the **real** KvK REST client talks to a WireMock
/// server (the stub forwards the two probe numbers to it) and the admin's `GET
/// /v1/onboarding-requests/{id}/enrichment-run` answers. [KvkEnrichmentRunIT] stubs the client in CDI and asserts the
/// stored run; this class adds the HTTP status mapping and the response contract.
///
/// The FAILED response is bound to the fixture `enrichment-run-kvk-failed.json`, which the admin portal's
/// `RequestDetailsView.spec.ts` renders too: a change to a field in the response turns this test red, and the same
/// change in the fixture turns the spec red when the spec reads that field (it reads the failed outcome's step and the
/// outcome, not `status` or `failureReason`). `id` and `ranAt` vary per run and are left out of the comparison.
///
/// @apiNote The client is built by hand with `QuarkusRestClientBuilder` against the WireMock base URI, not injected
///          under the `kvk-api` config key. The `kvk.api.base-url` wiring and that key's other client settings are not
///          under test here.
@QuarkusTest
@TestProfile(ConditionalEnricherGatesOnProfile.class)
@Tag("requires-database")
class KvkEnrichmentRunWireMockIT {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final Duration ASYNC_RUN_TIMEOUT = Duration.ofSeconds(20);
    private static final ObjectMapper MAPPER = new ObjectMapper();

    /// Fixed (the failure reason embeds it, and the fixture must match), check-digit valid, and seeded by no
    /// other test.
    private static final String FAILING_KVK = "69190011";
    private static final String UNKNOWN_KVK = "69190038";

    /// A body shaped like KvK's IPD0005 reply for an unknown number (error code, omschrijving, zero traceId, status
    /// 404). The omschrijving is a stand-in, not a verbatim capture: NlKvkEnricher reacts to the status code only.
    private static final String IPD0005_BODY = """
            {"fout":[{"code":"IPD0005","omschrijving":"Het opgegeven KvK-nummer is niet gevonden."}],\
            "traceId":"00000000-0000-0000-0000-000000000000","status":404}""";

    private static final Path FAILED_FIXTURE = ModuleFiles
            .at("../asr-admin-portal/src/main/webui/src/__fixtures__/enrichment-run-kvk-failed.json");

    private static WireMockServer wireMock;
    private static KvkBasisprofielClient wireMockClient;

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingEnrichment service;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    @RestClient
    StubKvkBasisprofielClient stubClient;

    @BeforeAll
    static void startWireMock() {
        wireMock = new WireMockServer(WireMockConfiguration.options().dynamicPort());
        wireMock.start();
        wireMockClient = QuarkusRestClientBuilder.newBuilder().baseUri(URI.create(wireMock.baseUrl()))
                .build(KvkBasisprofielClient.class);
    }

    @AfterAll
    static void stopWireMock() throws IOException {
        try {
            if (wireMockClient != null) {
                // The builder returns a proxy that is Closeable; the client interface declares no close().
                ((Closeable) wireMockClient).close();
            }
        } finally {
            if (wireMock != null) {
                wireMock.stop();
            }
        }
    }

    @BeforeEach
    void resetWireMockAndForwardTheProbeNumbers() {
        wireMock.resetAll();
        stubClient.reset();
        stubClient.forwardTo(FAILING_KVK, wireMockClient);
        stubClient.forwardTo(UNKNOWN_KVK, wireMockClient);
    }

    @AfterEach
    void clearForwards() {
        stubClient.reset();
    }

    @Test
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void kvkAnswers503_runIsFailedWithTheStepAndReason_andMatchesTheSharedFixture() throws IOException {
        wireMock.stubFor(
                get(urlPathEqualTo("/basisprofielen/" + FAILING_KVK)).willReturn(aResponse().withStatus(503)));
        var request = seedInProgress(FAILING_KVK);
        var requestId = request.id;

        submitAsOwner(request);
        awaitReviewRun(requestId);

        var body = given().when().get("/v1/onboarding-requests/" + requestId + "/enrichment-run").then()
                .statusCode(200).extract().asString();
        var response = (ObjectNode) MAPPER.readTree(body);
        assertThat(response.get("status").asText()).isEqualTo("FAILED");
        var outcome = response.get("enricherOutcomes").get(0);
        assertThat(outcome.get("outcome").asText()).isEqualTo("FAILED");
        assertThat(outcome.get("failedStep").asText()).isEqualTo("NlKvkEnricher");
        assertThat(outcome.get("failureReason").asText()).isEqualTo("KvK API returned HTTP 503 for " + FAILING_KVK);

        var fixture = (ObjectNode) MAPPER.readTree(Files.readString(FAILED_FIXTURE));
        for (var volatileField : new String[] { "id", "ranAt" }) {
            response.remove(volatileField);
            fixture.remove(volatileField);
        }
        assertThat(response).isEqualTo(fixture);
    }

    @Test
    @TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
    void kvkAnswers404WithIpd0005_runSucceedsAndTheRegisterEvidenceIsRejectedNotFound() throws IOException {
        wireMock
                .stubFor(get(urlPathEqualTo("/basisprofielen/" + UNKNOWN_KVK)).willReturn(aResponse().withStatus(404)
                        .withHeader("Content-Type", "application/json").withBody(IPD0005_BODY)));
        var request = seedInProgress(UNKNOWN_KVK);
        var requestId = request.id;

        submitAsOwner(request);
        awaitReviewRun(requestId);

        assertThat(service.latestEnrichmentRun(requestId).orElseThrow().status()).isEqualTo("SUCCEEDED");
        var detail = MAPPER.readTree(given().when().get("/v1/onboarding-requests/" + requestId).then()
                .statusCode(200).extract().asString());
        var registerEvidence = StreamSupport.stream(detail.get("identifiers").spliterator(), false)
                .flatMap(identifier -> StreamSupport.stream(identifier.get("evidences").spliterator(), false))
                .filter(evidence -> "RegisterExtract".equals(evidence.get("type").asText())).toList();
        assertThat(registerEvidence).hasSize(1);
        assertThat(registerEvidence.getFirst().get("validationStatus").asText()).isEqualTo("Rejected");
        assertThat(registerEvidence.getFirst().get("reasonCode").asText()).isEqualTo("NotFoundInRegister");
    }

    private OnboardingRequest seedInProgress(String kvkNummer) {
        return fixtures.aRequest().legalName("Kvk Wire Probe")
                .identifier(KVK, kvkNummer, AttributeWithEvidence.Status.Pending).withoutRegisterExtract()
                .in(OnboardingRequest.Status.InProgress);
    }

    /// Submits as the request's own owner, which dispatches the asynchronous Review run after the commit.
    private void submitAsOwner(OnboardingRequest request) {
        transitions.submit(request.id, new Actor(Objects.requireNonNull(request.applicantUserId)));
    }

    /// Waits for the REVIEW-triggered run specifically, so the synchronous submission run's own record never stands in.
    private void awaitReviewRun(UUID requestId) {
        await("async Review run persists its record").atMost(ASYNC_RUN_TIMEOUT)
                .until(() -> service.latestEnrichmentRun(requestId).map(run -> "REVIEW".equals(run.trigger()))
                        .orElse(false));
    }
}
