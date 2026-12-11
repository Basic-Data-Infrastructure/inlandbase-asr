package org.bdinetwork.asr.config;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// No Participant Realm client offers the password grant (direct access grants) unless it is listed in
/// [#KEEPS_PASSWORD_GRANT] with the reason it needs it. A password grant mints a user's token outside the browser login
/// flow, and so outside its second factor; every caller of this realm signs in through the browser or authenticates as
/// itself with `client_credentials`.
///
/// @implNote A realm import never updates a realm that already exists, so these files only reach a fresh realm; the live
///           realms take the same change from `scripts/keycloak/disable-participant-realm-password-grants.sh`.
class ParticipantRealmPasswordGrantFilesTest {

    private static final String PARTICIPANT_REALM = "asr-participant-realm.json";

    /// Client id to the reason it keeps the password grant. Empty: no client of this realm needs one.
    static final Map<String, String> KEEPS_PASSWORD_GRANT = Map.of();

    private static final ObjectMapper MAPPER = new ObjectMapper();

    static List<Path> participantRealmExports() throws IOException {
        var exports = new ArrayList<Path>();
        for (var directory : AdminRealmFilesTest.realmDirectories()) {
            exports.add(ModuleFiles.at(directory).resolve(PARTICIPANT_REALM));
        }
        return exports;
    }

    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @Test
    void theSweep_coversDevServicesPreviewAndEveryEnvironment() throws IOException {
        assertThat(participantRealmExports().stream().map(Path::toString).toList())
                .anyMatch(path -> path.contains("/src/dev-services/keycloak/"))
                .anyMatch(path -> path.contains("/azure-cluster/keycloak/realms/"))
                .anyMatch(path -> path.contains("/envs/dev/")).anyMatch(path -> path.contains("/envs/tst/"))
                .anyMatch(path -> path.contains("/envs/acc/"));
    }

    @ParameterizedTest
    @MethodSource("participantRealmExports")
    void noClient_offersThePasswordGrant_unlessItIsListedWithAReason(Path file) {
        var offering = new ArrayList<String>();
        for (var client : read(file).path("clients")) {
            if (client.path("directAccessGrantsEnabled").asBoolean(false)) {
                offering.add(client.path("clientId").asText());
            }
        }

        assertThat(offering).as("clients offering the password grant in %s", file)
                .allMatch(KEEPS_PASSWORD_GRANT::containsKey);
    }

    /// The clients the ticket names are present, so the sweep above cannot pass by their absence.
    @ParameterizedTest
    @MethodSource("participantRealmExports")
    void theNamedClients_arePresentAndRefuseThePasswordGrant(Path file) {
        var clients = new ArrayList<JsonNode>();
        read(file).path("clients").forEach(clients::add);

        assertThat(clients).as("admin-cli and quarkus-app in %s", file)
                .filteredOn(client -> List.of("admin-cli", "quarkus-app").contains(client.path("clientId").asText()))
                .hasSize(2).allMatch(client -> client.path("directAccessGrantsEnabled").isBoolean()
                        && !client.path("directAccessGrantsEnabled").asBoolean());
    }

    private static JsonNode read(Path file) {
        try {
            return MAPPER.readTree(file.toFile());
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
