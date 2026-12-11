package org.bdinetwork.asr.config;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;

import jakarta.inject.Inject;

import org.bdinetwork.asr.testsupport.AccessTokens;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.keycloak.admin.client.Keycloak;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.asr.testsupport.AccessTokens.audience;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// Tokens Keycloak actually mints for the two callers of asr-service whose clients did not name it as their audience:
/// the admin portal BFF and the claims mapper's service account. `AsrServiceAudienceRealmFilesTest` reads the mappers
/// off the realm files; only a real token shows Keycloak applies them.
///
/// @implNote `asr-admin-portal` signs people in through the code flow only, so its token is Keycloak's own example
///           access token for a seeded administrator — the same mappers, without a browser.
@QuarkusTest
@Tag("requires-database")
@TestProfile(AdminRealmIssuerTestProfile.class)
class AsrServiceAudienceTokenIT {

    private static final String AUDIENCE = "asr-service";

    /// The realm export's fixed id for the seeded administrator `anneke`.
    private static final String ANNEKE_ADMIN_SUB = "3b9e6d21-7f4a-4c85-a0d2-6e1f9b7c4a58";

    private static final ObjectMapper JSON = new ObjectMapper();

    @Inject
    Keycloak keycloak;

    @SuppressWarnings("NullAway.Init") // Quarkus injects the config value before each test
    @ConfigProperty(name = "quarkus.keycloak.admin-client.server-url")
    String keycloakServerUrl;

    @Test
    void theClaimsMappersServiceAccountToken_namesAsrServiceAsItsAudience() throws Exception {
        assertClaimsMapperTokenNamesAsrService();
    }

    @Test
    void anAdminPortalAccessToken_namesAsrServiceAsItsAudience() throws Exception {
        assertAdminPortalTokenNamesAsrService();
    }

    private void assertClaimsMapperTokenNamesAsrService() throws IOException, InterruptedException {
        var token = AccessTokens.clientCredentials(keycloakServerUrl, "asr-participant", "external-claims-mapper",
                "secret");

        assertThat(audience(token)).contains(AUDIENCE);
    }

    private void assertAdminPortalTokenNamesAsrService() throws IOException, InterruptedException {
        var portal = keycloak.realm("asr-admin").clients().findByClientId("asr-admin-portal").getFirst().getId();
        var response = send(HttpRequest
                .newBuilder(URI.create(keycloakServerUrl + "/admin/realms/asr-admin/clients/" + portal
                        + "/evaluate-scopes/generate-example-access-token?scope=openid&userId="
                        + URLEncoder.encode(ANNEKE_ADMIN_SUB, StandardCharsets.UTF_8)))
                .header("Authorization", "Bearer " + keycloak.tokenManager().getAccessTokenString()).GET());

        assertThat(response.path("azp").asText()).as("precondition: the token is the admin portal's")
                .isEqualTo("asr-admin-portal");
        assertThat(audience(response)).contains(AUDIENCE);
    }

    private static JsonNode send(HttpRequest.Builder request) throws IOException, InterruptedException {
        try (var client = HttpClient.newHttpClient()) {
            var response = client.send(request.build(), HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).as("%s: %s", response.uri(), response.body()).isEqualTo(200);
            return JSON.readTree(response.body());
        }
    }
}
