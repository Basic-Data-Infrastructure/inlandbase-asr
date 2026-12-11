package org.bdinetwork.asr.config;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// The Participant Realm has no `external-claims` client scope: the claims mapper is reached through the
/// `legal_identifiers` scope, and no mapper calls a `/v1/userinfo` endpoint. A realm import never updates a realm that
/// already exists, so the live realms drop the scope with `scripts/keycloak/remove-external-claims-scope.sh`.
class ExternalClaimsScopeRealmFilesTest {

    private static final String SCOPE = "external-claims";
    private static final String PARTICIPANT_REALM = "asr-participant-realm.json";
    private static final ObjectMapper MAPPER = new ObjectMapper();

    static List<Path> participantRealms() throws IOException {
        var realms = new ArrayList<Path>();
        for (var directory : AdminRealmFilesTest.realmDirectories()) {
            realms.add(ModuleFiles.at(directory).resolve(PARTICIPANT_REALM));
        }
        return realms;
    }

    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @Test
    void theSweep_coversDevServicesPreviewAndEveryEnvironment() throws IOException {
        assertThat(participantRealms().stream().map(Path::toString).toList())
                .anyMatch(path -> path.contains("/src/dev-services/keycloak/"))
                .anyMatch(path -> path.contains("/azure-cluster/keycloak/realms/"))
                .anyMatch(path -> path.contains("/envs/dev/"))
                .anyMatch(path -> path.contains("/envs/tst/"))
                .anyMatch(path -> path.contains("/envs/acc/"))
                .allMatch(path -> Files.isRegularFile(Path.of(path)));
    }

    @ParameterizedTest
    @MethodSource("participantRealms")
    void noClientScopeIsNamedExternalClaims(Path file) {
        for (var scope : read(file).path("clientScopes")) {
            assertThat(scope.path("name").asText()).as("client scope in %s", file).isNotEqualTo(SCOPE);
        }
    }

    @ParameterizedTest
    @MethodSource("participantRealms")
    void externalClaimsIsNotARealmDefaultScope(Path file) {
        var realm = read(file);

        assertThat(strings(realm.path("defaultDefaultClientScopes"))).as("defaultDefaultClientScopes in %s", file)
                .doesNotContain(SCOPE);
        assertThat(strings(realm.path("defaultOptionalClientScopes"))).as("defaultOptionalClientScopes in %s", file)
                .doesNotContain(SCOPE);
    }

    @ParameterizedTest
    @MethodSource("participantRealms")
    void noClientAttachesExternalClaims(Path file) {
        for (var client : read(file).path("clients")) {
            var clientId = client.path("clientId").asText();
            assertThat(strings(client.path("defaultClientScopes"))).as("default scopes of %s in %s", clientId, file)
                    .doesNotContain(SCOPE);
            assertThat(strings(client.path("optionalClientScopes"))).as("optional scopes of %s in %s", clientId, file)
                    .doesNotContain(SCOPE);
        }
    }

    @ParameterizedTest
    @MethodSource("participantRealms")
    void noMapperCallsAUserinfoEndpoint(Path file) {
        var realm = read(file);
        var owners = new ArrayList<JsonNode>();
        realm.path("clientScopes").forEach(owners::add);
        realm.path("clients").forEach(owners::add);

        for (var owner : owners) {
            for (var mapper : owner.path("protocolMappers")) {
                assertThat(mapper.path("config").path("remoteEndpoint").asText())
                        .as("mapper %s in %s", mapper.path("name").asText(), file).doesNotEndWith("/v1/userinfo");
            }
        }
    }

    private static List<String> strings(JsonNode array) {
        var values = new ArrayList<String>();
        array.forEach(value -> values.add(value.asText()));
        return values;
    }

    private static JsonNode read(Path path) {
        try {
            return MAPPER.readTree(Files.readString(path));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
