package org.bdinetwork.asr.config;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;

import org.bdinetwork.asr.testsupport.KeycloakAdmin;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.condition.EnabledIf;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;

import static org.assertj.core.api.Assertions.assertThat;

/// The deployed realm exports name the sender as `${ASR_MAIL_FROM_ADDRESS:default}` placeholders; only Keycloak's own
/// `--import-realm` can show that the placeholder-with-default syntax resolves (the admin API takes the text literally
/// and rejects it). A real Keycloak, with no mail variable set, imports a probe realm carrying each export's
/// `smtpServer` block and reports the network's default sender back.
///
/// @implNote The probe realm holds only the `smtpServer` block: the full exports need provider jars and secrets this
///           test has no reason to supply. The `${MAILPIT_SMTP_*}` credential placeholders are given values for the same
///           reason. The DevServices copies are not probed: Quarkus imports them over the admin API, which does not
///           resolve placeholders, so they carry the default literally.
@Tag("requires-database")
@EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
class RealmSenderPlaceholderIT {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    @SuppressWarnings("NullAway.Init") // set in @BeforeAll
    private static GenericContainer<?> container;

    @SuppressWarnings("NullAway.Init") // set in @BeforeAll
    private static String keycloakUrl;

    static java.util.List<Path> deployedRealmExports() throws IOException {
        return AdminRealmFilesTest.mailSendingRealmExports().stream()
                .filter(file -> !file.toString().contains("/src/dev-services/")).toList();
    }

    private static String probeRealm(Path export) {
        return "sender-probe-" + Math.abs(export.toString().hashCode());
    }

    @BeforeAll
    static void startKeycloak() throws IOException {
        var directory = Files.createTempDirectory("sender-probes");
        container = new GenericContainer<>(KeycloakAdmin.keycloakImage()).withExposedPorts(8080)
                .withEnv("KC_BOOTSTRAP_ADMIN_USERNAME", "admin").withEnv("KC_BOOTSTRAP_ADMIN_PASSWORD", "admin")
                .withEnv("MAILPIT_SMTP_USER", "probe").withEnv("MAILPIT_SMTP_PASSWORD", "probe")
                .withCommand("start-dev", "--import-realm");
        for (var export : deployedRealmExports()) {
            var realm = probeRealm(export);
            var probe = JsonNodeFactory.instance.objectNode().put("realm", realm).put("enabled", true);
            probe.set("smtpServer", MAPPER.readTree(Files.readString(export)).path("smtpServer"));
            var file = Files.writeString(directory.resolve(realm + "-realm.json"), probe.toString());
            container.withCopyFileToContainer(MountableFile.forHostPath(file),
                    "/opt/keycloak/data/import/" + file.getFileName());
        }
        container.waitingFor(Wait.forHttp("/realms/" + probeRealm(deployedRealmExports().getLast())).forPort(8080)
                .withStartupTimeout(Duration.ofMinutes(3)));
        container.start();
        keycloakUrl = "http://" + container.getHost() + ":" + container.getMappedPort(8080);
    }

    @AfterAll
    static void stopKeycloak() {
        container.stop();
    }

    @ParameterizedTest
    @MethodSource("deployedRealmExports")
    void theImportedSender_withNoMailVariables_isTheNetworkDefault(Path export) throws Exception {
        var realm = probeRealm(export);
        JsonNode smtp = KeycloakAdmin.admin(keycloakUrl, "GET", "/admin/realms/" + realm).path("smtpServer");

        assertThat(smtp.path("from").asText()).as("smtpServer.from imported from %s", export)
                .isEqualTo("noreply@inlandbase.com");
        assertThat(smtp.path("fromDisplayName").asText()).as("smtpServer.fromDisplayName imported from %s", export)
                .isEqualTo("Connected Trade Network");
    }
}
