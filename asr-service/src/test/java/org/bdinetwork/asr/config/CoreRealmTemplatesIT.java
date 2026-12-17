package org.bdinetwork.asr.config;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import org.bdinetwork.asr.testsupport.KeycloakAdmin;
import org.bdinetwork.asr.testsupport.KeycloakConfigCli;
import org.bdinetwork.asr.testsupport.KeycloakConfigCli.RemoteState;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;

import static org.assertj.core.api.Assertions.assertThat;

/// Applies the Core starting templates with kcc to a Keycloak without the Inlandbase theme.
@Tag("requires-database")
class CoreRealmTemplatesIT {

    @Test
    void templates_applyAndReapplyWithoutRemovingRuntimePopulation() throws Exception {
        var image = System.getProperty("bdi.keycloak.base.image");
        var useBaseImage = image != null && !image.isBlank();
        try (var network = Network.newNetwork();
                var keycloak = new GenericContainer<>(useBaseImage ? image : KeycloakAdmin.keycloakImage())
                        .withNetwork(network).withNetworkAliases("keycloak").withExposedPorts(8080)
                        .withEnv("KC_BOOTSTRAP_ADMIN_USERNAME", "admin")
                        .withEnv("KC_BOOTSTRAP_ADMIN_PASSWORD", "admin").withEnv("KC_DB", "dev-file")
                        .withCreateContainerCmdModifier(command -> command.withEntrypoint("/opt/keycloak/bin/kc.sh"))
                        .withCommand("start-dev")
                        .waitingFor(Wait.forHttp("/realms/master").forPort(8080)
                                .withStartupTimeout(Duration.ofMinutes(3)))) {
            if (!useBaseImage) {
                for (var jar : List.of("external-claims-mapper-26.8.3-0.jar", "keycloak-magic-link-0.82.jar",
                        "kc-reset-credentials-user-by-id.jar")) {
                    keycloak.withCopyFileToContainer(
                            MountableFile.forHostPath(ModuleFiles.at("src/dev-services/keycloak/" + jar)),
                            "/opt/keycloak/providers/" + jar);
                }
            }
            keycloak.start();
            var url = "http://" + keycloak.getHost() + ":" + keycloak.getMappedPort(8080);
            var files = List.of(ModuleFiles.at("../keycloak/core-realms/asr-participant.yaml"),
                    ModuleFiles.at("../keycloak/core-realms/asr-admin.yaml"));
            var variables = Map.ofEntries(
                    Map.entry("ASR_PORTAL_HOST", "participant.example.test"),
                    Map.entry("ASR_ADMIN_PORTAL_HOST", "admin.example.test"),
                    Map.entry("ASR_API_HOST", "api.example.test"),
                    Map.entry("SMTP_HOST", "smtp.example.test"),
                    Map.entry("ASR_MAIL_FROM_ADDRESS", "asr@example.test"),
                    Map.entry("ASR_MAIL_FROM_NAME", "ASR"),
                    Map.entry("SMTP_USER", "test-user"), Map.entry("SMTP_PASSWORD", "test-password"),
                    Map.entry("ASR_FRONTEND_CLIENT_SECRET", "test-frontend-secret"),
                    Map.entry("ASR_ADMIN_PORTAL_CLIENT_SECRET", "test-admin-portal-secret"),
                    Map.entry("EXTERNAL_CLAIMS_MAPPER_CLIENT_SECRET", "test-mapper-secret"),
                    Map.entry("ASR_SERVICE_ADMIN_CLIENT_SECRET", "test-service-secret"),
                    Map.entry("ASR_ADMIN_REALM_SERVICE_ADMIN_CLIENT_SECRET", "test-admin-service-secret"),
                    Map.entry("QUARKUS_APP_CLIENT_SECRET", "test-quarkus-secret"),
                    Map.entry("QUARKUS_APP_REDIRECT_URI", "https://quarkus.example.test/callback"));

            var first = KeycloakConfigCli.run(network, files, variables, RemoteState.ON);
            assertThat(first.exitCode()).as(first.logs()).isZero();
            for (var realm : List.of("asr-participant", "asr-admin")) {
                var applied = KeycloakAdmin.admin(url, "GET", "/admin/realms/" + realm);
                assertThat(applied.path("loginTheme").asText()).isEqualTo("keycloak.v2");
                assertThat(applied.path("emailTheme").asText()).isEqualTo("keycloak");
                var users = KeycloakAdmin.admin(url, "GET", "/admin/realms/" + realm + "/users");
                users.forEach(user -> assertThat(user.path("username").asText()).startsWith("service-account-"));
            }
            var quarkusClients = KeycloakAdmin.admin(url, "GET",
                    "/admin/realms/asr-participant/clients?clientId=quarkus-app");
            assertThat(quarkusClients).hasSize(1);
            assertThat(quarkusClients.path(0).path("redirectUris").path(0).asText())
                    .isEqualTo("https://quarkus.example.test/callback");
            try (var client = HttpClient.newHttpClient()) {
                var auth = URI.create(url + "/realms/asr-participant/protocol/openid-connect/auth"
                        + "?client_id=asr-frontend&response_type=code&scope=openid"
                        + "&redirect_uri=http%3A%2F%2Flocalhost%3A8081%2F"
                        + "&code_challenge=abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG&code_challenge_method=S256");
                var page = client.send(HttpRequest.newBuilder(auth).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                assertThat(page.statusCode()).isEqualTo(200);
                assertThat(page.body()).contains("/login/keycloak.v2/").doesNotContain("keycloakify-starter");
                var invalidRedirect = URI.create(url + "/realms/asr-participant/protocol/openid-connect/auth"
                        + "?client_id=quarkus-app&response_type=code&scope=openid"
                        + "&redirect_uri=https%3A%2F%2Funapproved.example.test%2Fcallback");
                var rejected = client.send(HttpRequest.newBuilder(invalidRedirect).GET().build(),
                        HttpResponse.BodyHandlers.ofString());
                assertThat(rejected.statusCode()).isEqualTo(400);
                assertThat(rejected.body()).contains("Invalid parameter: redirect_uri");
            }

            var participant = "/admin/realms/asr-participant";
            KeycloakAdmin.admin(url, "POST", participant + "/users",
                    "{\"username\":\"runtime@example.test\",\"email\":\"runtime@example.test\",\"enabled\":true}");
            KeycloakAdmin.admin(url, "POST", participant + "/organizations",
                    "{\"name\":\"Runtime Organization\",\"alias\":\"runtime-organization\"}");
            var second = KeycloakConfigCli.run(network, files, variables, RemoteState.ON);
            assertThat(second.exitCode()).as(second.logs()).isZero();
            assertThat(KeycloakAdmin.admin(url, "GET", participant + "/users?username=runtime%40example.test"))
                    .hasSize(1);
            assertThat(KeycloakAdmin.admin(url, "GET", participant + "/organizations?search=Runtime"))
                    .hasSize(1);
        }
    }
}
