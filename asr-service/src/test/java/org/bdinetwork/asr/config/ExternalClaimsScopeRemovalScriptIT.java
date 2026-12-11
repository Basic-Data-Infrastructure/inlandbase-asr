package org.bdinetwork.asr.config;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import org.bdinetwork.asr.testsupport.AccessTokens;
import org.bdinetwork.asr.testsupport.KeycloakAdmin;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;

import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;

import static org.assertj.core.api.Assertions.assertThat;

/// A live Participant Realm may still carry the `external-claims` client scope and a realm import never updates it, so
/// the removal script is what reaches it: the check reports without writing, `--apply` detaches and deletes the scope,
/// and a second `--apply` changes nothing.
///
/// @implNote The test puts the scope back into the freshly imported realm to have something to remove, so it runs on a
///           Keycloak of its own. Outside Quarkus the Keycloak admin client has no REST client to run on, so the admin
///           API is called over plain HTTP.
@Tag("requires-database")
class ExternalClaimsScopeRemovalScriptIT {

    private static final String SCOPE = "external-claims";
    private static final String REMOVAL_SCRIPT = "../scripts/keycloak/remove-external-claims-scope.sh";
    private static final String REALM_PATH = "/admin/realms/asr-participant";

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
                .waitingFor(Wait.forHttp("/realms/asr-participant").forPort(8080)
                        .withStartupTimeout(Duration.ofMinutes(3)));
        container.start();
        keycloakUrl = "http://" + container.getHost() + ":" + container.getMappedPort(8080);
    }

    @AfterAll
    static void stopOwnKeycloak() {
        container.stop();
    }

    @Test
    void theCheck_onTheImportedRealm_reportsTheScopeAbsent() throws Exception {
        var check = runScript();

        assertThat(check.exitCode()).as(check.output()).isZero();
        assertThat(check.output()).contains("absent");
    }

    @Test
    void theApply_detachesAndDeletesTheScope_andASecondApplyChangesNothing() throws Exception {
        var scopeId = reAddTheScope();

        var check = runScript("--check");
        assertThat(check.exitCode()).as(check.output()).isEqualTo(3);
        assertThat(check.output()).contains("PRESENT  asr-participant has client scope external-claims",
                "realm default client scope", "default scope of client asr-frontend",
                "optional scope of client quarkus-app");
        assertThat(scopeNames()).as("the check writes nothing").contains(SCOPE);
        assertThat(defaultDefaultScopeNames()).contains(SCOPE);

        var apply = runScript("--apply");
        assertThat(apply.exitCode()).as(apply.output()).isZero();
        assertThat(apply.output()).contains("removed  external-claims from the realm default client scopes",
                "removed  external-claims from client asr-frontend (default)",
                "removed  external-claims from client quarkus-app (optional)",
                "deleted  client scope external-claims");
        assertThat(scopeNames()).doesNotContain(SCOPE);
        assertThat(defaultDefaultScopeNames()).doesNotContain(SCOPE);
        assertThat(clientScopeNames("asr-frontend")).doesNotContain(SCOPE);
        assertThat(clientScopeNames("quarkus-app")).doesNotContain(SCOPE);

        var after = runScript("--check");
        assertThat(after.exitCode()).as(after.output()).isZero();
        assertThat(after.output()).contains("absent");

        var again = runScript("--apply");
        assertThat(again.exitCode()).as(again.output()).isZero();
        assertThat(again.output()).doesNotContain("removed", "deleted").contains("absent");

        assertThat(scopeNames()).as("legal_identifiers is untouched %s", scopeId).contains("legal_identifiers");
        assertThat(AccessTokens.clientCredentials(keycloakUrl, "asr-participant", "external-claims-mapper", "secret"))
                .isNotBlank();
    }

    @Test
    void theApply_onARealmOptionalDefaultScope_removesItFromThatListToo() throws Exception {
        var id = reAddTheScopeAsRealmOptionalDefaultOnly();

        var check = runScript("--check");
        assertThat(check.exitCode()).as(check.output()).isEqualTo(3);
        assertThat(check.output()).contains("PRESENT  external-claims is a realm optional default client scope",
                "default scope of client asr-frontend", "optional scope of client quarkus-app")
                .doesNotContain("is a realm default client scope");
        assertThat(defaultOptionalScopeNames()).as("the check writes nothing %s", id).contains(SCOPE);

        var apply = runScript("--apply");
        assertThat(apply.exitCode()).as(apply.output()).isZero();
        assertThat(apply.output()).contains("removed  external-claims from the realm optional default client scopes",
                "removed  external-claims from client asr-frontend (default)",
                "removed  external-claims from client quarkus-app (optional)");
        assertThat(defaultOptionalScopeNames()).doesNotContain(SCOPE);
        assertThat(scopeNames()).doesNotContain(SCOPE);
        assertThat(clientScopeNames("asr-frontend")).doesNotContain(SCOPE);
        assertThat(clientScopeNames("quarkus-app")).doesNotContain(SCOPE);

        var after = runScript("--check");
        assertThat(after.exitCode()).as(after.output()).isZero();
        assertThat(after.output()).contains("absent");
        assertThat(scopeNames()).contains("legal_identifiers");
    }

    @ParameterizedTest
    @CsvSource({ "default,--check", "default,--apply", "optional,--check", "optional,--apply" })
    void aFailedRealmDefaultMembershipLookup_failsBeforeAnyWrite(String failingList, String mode) throws Exception {
        var requests = new CopyOnWriteArrayList<String>();
        var stub = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        stub.createContext("/", exchange -> {
            try (exchange) {
                var path = exchange.getRequestURI().getPath();
                requests.add(exchange.getRequestMethod() + " " + path);
                var failing = path.equals(REALM_PATH + "/default-" + failingList + "-client-scopes");
                var bytes = (failing ? "boom" : stubBody(path)).getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(failing ? 500 : 200, bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        stub.start();
        try {
            var run = runScriptAgainst("http://127.0.0.1:" + stub.getAddress().getPort(), "stub-token", mode);

            assertThat(run.exitCode()).as(run.output()).isNotZero().isNotEqualTo(3);
            assertThat(run.output()).contains("GET " + REALM_PATH + "/default-" + failingList + "-client-scopes");
            assertThat(requests).as("no write reached the server").allMatch(r -> r.startsWith("GET "));
        } finally {
            stub.stop(0);
        }
    }

    private static String stubBody(String path) {
        if (path.endsWith("/clients")) {
            return "[{\"id\":\"c1\",\"clientId\":\"app\",\"defaultClientScopes\":[\"" + SCOPE + "\"]}]";
        }
        if (path.equals(REALM_PATH + "/client-scopes")) {
            return "[{\"id\":\"s1\",\"name\":\"" + SCOPE + "\"}]";
        }
        return "[]";
    }

    /// Recreates the scope as a live realm may have it: a realm default scope, a default scope of `asr-frontend` and an
    /// optional scope of `quarkus-app`.
    private static String reAddTheScope() throws IOException, InterruptedException {
        KeycloakAdmin.admin(keycloakUrl, "POST", REALM_PATH + "/client-scopes",
                "{\"name\":\"" + SCOPE + "\",\"protocol\":\"openid-connect\"}");
        var id = scopeId();
        KeycloakAdmin.admin(keycloakUrl, "PUT", REALM_PATH + "/default-default-client-scopes/" + id, "");
        KeycloakAdmin.admin(keycloakUrl, "PUT", clientPath("asr-frontend") + "/default-client-scopes/" + id, "");
        KeycloakAdmin.admin(keycloakUrl, "PUT", clientPath("quarkus-app") + "/optional-client-scopes/" + id, "");
        return id;
    }

    /// The scope as a realm optional default only, plus a default and an optional client attachment.
    private static String reAddTheScopeAsRealmOptionalDefaultOnly() throws IOException, InterruptedException {
        KeycloakAdmin.admin(keycloakUrl, "POST", REALM_PATH + "/client-scopes",
                "{\"name\":\"" + SCOPE + "\",\"protocol\":\"openid-connect\"}");
        var id = scopeId();
        KeycloakAdmin.admin(keycloakUrl, "PUT", REALM_PATH + "/default-optional-client-scopes/" + id, "");
        KeycloakAdmin.admin(keycloakUrl, "PUT", clientPath("asr-frontend") + "/default-client-scopes/" + id, "");
        KeycloakAdmin.admin(keycloakUrl, "PUT", clientPath("quarkus-app") + "/optional-client-scopes/" + id, "");
        return id;
    }

    private static String scopeId() throws IOException, InterruptedException {
        for (var scope : KeycloakAdmin.admin(keycloakUrl, "GET", REALM_PATH + "/client-scopes")) {
            if (SCOPE.equals(scope.path("name").asText())) {
                return scope.get("id").asText();
            }
        }
        throw new AssertionError("no client scope " + SCOPE);
    }

    private static List<String> scopeNames() throws IOException, InterruptedException {
        return names(KeycloakAdmin.admin(keycloakUrl, "GET", REALM_PATH + "/client-scopes"));
    }

    private static List<String> defaultDefaultScopeNames() throws IOException, InterruptedException {
        return names(KeycloakAdmin.admin(keycloakUrl, "GET", REALM_PATH + "/default-default-client-scopes"));
    }

    private static List<String> defaultOptionalScopeNames() throws IOException, InterruptedException {
        return names(KeycloakAdmin.admin(keycloakUrl, "GET", REALM_PATH + "/default-optional-client-scopes"));
    }

    private static List<String> clientScopeNames(String clientId) throws IOException, InterruptedException {
        var names = new ArrayList<>(
                names(KeycloakAdmin.admin(keycloakUrl, "GET", clientPath(clientId) + "/default-client-scopes")));
        names.addAll(names(KeycloakAdmin.admin(keycloakUrl, "GET", clientPath(clientId) + "/optional-client-scopes")));
        return names;
    }

    private static List<String> names(JsonNode array) {
        var names = new ArrayList<String>();
        array.forEach(node -> names.add(node.path("name").asText()));
        return names;
    }

    private static String clientPath(String clientId) throws IOException, InterruptedException {
        var clients = KeycloakAdmin.admin(keycloakUrl, "GET", REALM_PATH + "/clients?exact=true&clientId=" + clientId);
        return REALM_PATH + "/clients/" + clients.get(0).get("id").asText();
    }

    private record ScriptRun(int exitCode, String output) {
    }

    private static ScriptRun runScript(String... arguments) throws IOException, InterruptedException {
        return runScriptAgainst(keycloakUrl, KeycloakAdmin.adminToken(keycloakUrl), arguments);
    }

    private static ScriptRun runScriptAgainst(String url, String token, String... arguments)
            throws IOException, InterruptedException {
        var command = new ArrayList<>(List.of("bash", ModuleFiles.at(REMOVAL_SCRIPT).toString()));
        command.addAll(List.of(arguments));
        var process = new ProcessBuilder(command).redirectErrorStream(true);
        process.environment().put("KEYCLOAK_URL", url);
        process.environment().put("KC_ADMIN_TOKEN", token);
        var running = process.start();
        var output = new String(running.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        return new ScriptRun(running.waitFor(), output);
    }
}
