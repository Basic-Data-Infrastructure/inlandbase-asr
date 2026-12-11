package org.bdinetwork.asr.config;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// TDR-CORE-0093: system tokens carry neither the caller's host and IP nor a `client_id` claim. Keycloak's default
/// `service_account` scope puts all three in through session-note mappers, so every Participant Realm file states that
/// scope's mappers as an explicit empty list, and no scope or client reads those session notes into a claim. A realm
/// re-exported from a live Keycloak that still has the mappers would otherwise bring them back unnoticed.
class ServiceAccountMappersRealmFilesTest {

    private static final String SCOPE = "service_account";
    private static final Set<String> SESSION_NOTES = Set.of("clientHost", "clientAddress", "client_id");
    private static final ObjectMapper MAPPER = new ObjectMapper();

    static List<Path> participantRealms() throws IOException {
        return ExternalClaimsScopeRealmFilesTest.participantRealms();
    }

    @ParameterizedTest
    @MethodSource("participantRealms")
    void theServiceAccountScope_listsNoMappers_explicitly(Path file) {
        var scope = serviceAccountScope(read(file), file);

        assertThat(scope.has("protocolMappers"))
                .as("%s in %s states protocolMappers, so a merging import removes live ones", SCOPE, file).isTrue();
        assertThat(scope.path("protocolMappers").isArray()).as("protocolMappers of %s in %s", SCOPE, file).isTrue();
        assertThat(scope.path("protocolMappers")).as("protocolMappers of %s in %s", SCOPE, file).isEmpty();
    }

    @ParameterizedTest
    @MethodSource("participantRealms")
    void noScopeOrClient_readsTheCallerSessionNotesIntoAClaim(Path file) {
        var realm = read(file);
        var owners = new ArrayList<JsonNode>();
        realm.path("clientScopes").forEach(owners::add);
        realm.path("clients").forEach(owners::add);

        for (var owner : owners) {
            for (var mapper : owner.path("protocolMappers")) {
                assertThat(mapper.path("config").path("user.session.note").asText())
                        .as("mapper %s in %s", mapper.path("name").asText(), file).isNotIn(SESSION_NOTES);
            }
        }
    }

    private static JsonNode serviceAccountScope(JsonNode realm, Path file) {
        for (var scope : realm.path("clientScopes")) {
            if (SCOPE.equals(scope.path("name").asText())) {
                return scope;
            }
        }
        throw new AssertionError("no client scope " + SCOPE + " in " + file);
    }

    private static JsonNode read(Path path) {
        try {
            return MAPPER.readTree(Files.readString(path));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
