package org.bdinetwork.asr.config;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.bdinetwork.asr.testsupport.AccessTokens;
import org.bdinetwork.asr.testsupport.KeycloakAdmin;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// A live Participant Realm still carries Keycloak's three default session-note mappers on the `service_account` scope,
/// and a realm import never updates it, so the removal script is what reaches it (TDR-CORE-0093): the check reports
/// without writing, `--apply` deletes exactly those three, a second `--apply` changes nothing, and a system's token
/// stops carrying the caller's host and IP.
///
/// @implNote The test puts the mappers back into the freshly imported realm to have something to remove, so it runs on a
///           Keycloak of its own. Outside Quarkus the Keycloak admin client has no REST client to run on, so the admin
///           API is called over plain HTTP.
@Tag("requires-database")
class ServiceAccountMappersRemovalScriptIT {

    private static final String REMOVAL_SCRIPT = "../scripts/keycloak/remove-service-account-mappers.sh";
    private static final String REALM = "asr-participant";
    private static final String REALM_PATH = "/admin/realms/" + REALM;
    private static final String SYSTEM_CLIENT = "system-mappers-removal-it";
    private static final String CUSTOM_MAPPER = "caller address for audit";
    private static final ObjectMapper JSON = new ObjectMapper();

    @SuppressWarnings("NullAway.Init") // set in @BeforeAll
    private static GenericContainer<?> container;
    @SuppressWarnings("NullAway.Init") // set in @BeforeAll
    private static String keycloakUrl;

    @BeforeAll
    static void startOwnKeycloak() throws IOException {
        container = new GenericContainer<>(KeycloakAdmin.keycloakImage()).withExposedPorts(8080)
                .withEnv("KC_BOOTSTRAP_ADMIN_USERNAME", "admin").withEnv("KC_BOOTSTRAP_ADMIN_PASSWORD", "admin")
                .withCopyFileToContainer(
                        MountableFile
                                .forHostPath(ModuleFiles.at("src/dev-services/keycloak/asr-participant-realm.json")),
                        "/opt/keycloak/data/import/asr-participant-realm.json")
                .withCommand("start-dev", "--import-realm")
                .waitingFor(Wait.forHttp("/realms/" + REALM).forPort(8080).withStartupTimeout(Duration.ofMinutes(3)));
        container.start();
        keycloakUrl = "http://" + container.getHost() + ":" + container.getMappedPort(8080);
    }

    @AfterAll
    static void stopOwnKeycloak() {
        container.stop();
    }

    @Test
    void theApply_removesTheThreeDefaultMappers_keepsACustomOne_andASecondApplyChangesNothing() throws Exception {
        var initial = runScript("--check");
        assertThat(initial.exitCode()).as("the imported realm has none: %s", initial.output()).isZero();
        assertThat(initial.output()).contains("absent");

        reAddTheDefaultMappers();
        addMapper(CUSTOM_MAPPER, "clientAddress", "caller_address");
        createSystemClient();
        assertThat(systemTokenClaims()).as("a system token carries the caller's host and IP before the apply")
                .containsKeys("clientHost", "clientAddress", "client_id");

        var check = runScript("--check");
        assertThat(check.exitCode()).as(check.output()).isEqualTo(3);
        assertThat(check.output()).contains("PRESENT  service_account scope has mapper \"Client Host\"",
                "PRESENT  service_account scope has mapper \"Client ID\"",
                "PRESENT  service_account scope has mapper \"Client IP Address\"").doesNotContain(CUSTOM_MAPPER);
        assertThat(mapperNames()).as("the check writes nothing").contains("Client Host", "Client ID",
                "Client IP Address");

        var apply = runScript("--apply");
        assertThat(apply.exitCode()).as(apply.output()).isZero();
        assertThat(apply.output()).contains("removed  mapper \"Client Host\"", "removed  mapper \"Client ID\"",
                "removed  mapper \"Client IP Address\"");
        assertThat(mapperNames()).as("only the defaults go; a custom mapper on the same session note stays")
                .containsExactly(CUSTOM_MAPPER);

        var after = runScript("--check");
        assertThat(after.exitCode()).as(after.output()).isZero();
        assertThat(after.output()).contains("absent");

        var again = runScript("--apply");
        assertThat(again.exitCode()).as(again.output()).isZero();
        assertThat(again.output()).doesNotContain("removed").contains("absent");

        assertThat(systemTokenClaims()).doesNotContainKeys("clientHost", "clientAddress", "client_id")
                .containsEntry("azp", SYSTEM_CLIENT);
    }

    /// Recreates the mappers as Keycloak puts them on a realm's `service_account` scope.
    private static void reAddTheDefaultMappers() throws IOException, InterruptedException {
        addMapper("Client Host", "clientHost", "clientHost");
        addMapper("Client ID", "client_id", "client_id");
        addMapper("Client IP Address", "clientAddress", "clientAddress");
    }

    private static void addMapper(String name, String sessionNote, String claim)
            throws IOException, InterruptedException {
        var mapper = Map.of("name", name, "protocol", "openid-connect", "protocolMapper",
                "oidc-usersessionmodel-note-mapper", "config",
                Map.of("user.session.note", sessionNote, "claim.name", claim, "jsonType.label", "String",
                        "access.token.claim", "true", "id.token.claim", "true", "introspection.token.claim", "true"));
        KeycloakAdmin.admin(keycloakUrl, "POST", scopePath() + "/protocol-mappers/models",
                JSON.writeValueAsString(mapper));
    }

    /// A confidential client with a service account, created the way the System provisioner creates one, so Keycloak
    /// gives it the `service_account` scope.
    private static void createSystemClient() throws IOException, InterruptedException {
        var client = Map.of("clientId", SYSTEM_CLIENT, "protocol", "openid-connect", "publicClient", false,
                "serviceAccountsEnabled", true, "standardFlowEnabled", false, "secret", "secret");
        KeycloakAdmin.admin(keycloakUrl, "POST", REALM_PATH + "/clients", JSON.writeValueAsString(client));
    }

    private static Map<String, Object> systemTokenClaims() throws IOException, InterruptedException {
        var token = AccessTokens.clientCredentials(keycloakUrl, REALM, SYSTEM_CLIENT, "secret");
        return JSON.convertValue(AccessTokens.claims(token), new TypeReference<>() {
        });
    }

    private static String scopePath() throws IOException, InterruptedException {
        for (var scope : KeycloakAdmin.admin(keycloakUrl, "GET", REALM_PATH + "/client-scopes")) {
            if ("service_account".equals(scope.path("name").asText())) {
                return REALM_PATH + "/client-scopes/" + scope.get("id").asText();
            }
        }
        throw new AssertionError("no client scope service_account");
    }

    private static List<String> mapperNames() throws IOException, InterruptedException {
        var names = new ArrayList<String>();
        for (JsonNode mapper : KeycloakAdmin.admin(keycloakUrl, "GET", scopePath() + "/protocol-mappers/models")) {
            names.add(mapper.path("name").asText());
        }
        return names;
    }

    private record ScriptRun(int exitCode, String output) {
    }

    private static ScriptRun runScript(String... arguments) throws IOException, InterruptedException {
        var command = new ArrayList<>(List.of("bash", ModuleFiles.at(REMOVAL_SCRIPT).toString()));
        command.addAll(List.of(arguments));
        var process = new ProcessBuilder(command).redirectErrorStream(true);
        process.environment().put("KEYCLOAK_URL", keycloakUrl);
        process.environment().put("KC_ADMIN_TOKEN", KeycloakAdmin.adminToken(keycloakUrl));
        var running = process.start();
        var output = new String(running.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        return new ScriptRun(running.waitFor(), output);
    }
}
