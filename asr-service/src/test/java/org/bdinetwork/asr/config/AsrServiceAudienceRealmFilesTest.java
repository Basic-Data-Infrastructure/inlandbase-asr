package org.bdinetwork.asr.config;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.stream.StreamSupport;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Which clients a realm export lets put `asr-service` in a token's `aud`: exactly the clients that call asr-service,
/// in every copy of both register realms. asr-service refuses a bearer token that does not name it as its audience
/// (`AsrServiceAudienceEnforcementIT`); a caller missing from this list is then locked out, and a client added to it can
/// mint tokens asr-service accepts. That check closes the MFA bypass only while none of these clients takes a password,
/// which is why the sweep below also pins the password grant off on every one of them.
///
/// @implNote A realm import never updates a realm that already exists, so these files only reach a fresh realm; the live
///           realms take the same mappers from `scripts/keycloak/apply-asr-service-audience-mappers.sh`.
class AsrServiceAudienceRealmFilesTest {

    private static final String AUDIENCE = "asr-service";
    private static final String CLAIMS_MAPPER = "external-claims-mapper";
    private static final String ADMIN_API_ACCOUNT = "asr-service-admin";
    private static final String ADMIN_API_SCOPE = "kc-admin-api";
    private static final String ADMIN_REALM = "asr-admin-realm.json";
    private static final String PARTICIPANT_REALM = "asr-participant-realm.json";
    private static final String DEV_SERVICES_PARTICIPANT_REALM = "src/dev-services/keycloak/" + PARTICIPANT_REALM;

    /// The participant portal BFF, the admin portal BFF and the claims mapper's service account: the three clients
    /// whose tokens asr-service receives.
    private static final Set<String> CALLERS = Set.of("asr-frontend", "asr-admin-portal", "external-claims-mapper");

    private static final ObjectMapper MAPPER = new ObjectMapper();

    static List<Path> registerRealmExports() throws IOException {
        var exports = new ArrayList<Path>();
        for (var directory : AdminRealmFilesTest.realmDirectories()) {
            for (var realm : List.of(ADMIN_REALM, PARTICIPANT_REALM)) {
                exports.add(ModuleFiles.at(directory).resolve(realm));
            }
        }
        return exports;
    }

    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @Test
    void theSweep_coversDevServicesPreviewAndEveryEnvironment() throws IOException {
        assertThat(registerRealmExports().stream().map(Path::toString).toList())
                .anyMatch(path -> path.contains("/src/dev-services/keycloak/"))
                .anyMatch(path -> path.contains("/azure-cluster/keycloak/realms/"))
                .anyMatch(path -> path.contains("/envs/dev/"))
                .anyMatch(path -> path.contains("/envs/tst/"))
                .anyMatch(path -> path.contains("/envs/acc/"))
                .allMatch(path -> Files.isRegularFile(Path.of(path)));
    }

    @ParameterizedTest
    @MethodSource("registerRealmExports")
    void theCallerInThisRealm_putsAsrServiceInItsAccessTokenAudience(Path file) {
        var caller = file.getFileName().toString().equals(ADMIN_REALM) ? "asr-admin-portal" : "external-claims-mapper";

        assertThat(audienceMappers(client(read(file), caller))).as("%s in %s", caller, file).hasSize(1)
                .allSatisfy(mapper -> assertThat(mapper.path("access.token.claim").asText()).isEqualTo("true"));
    }

    /// Keycloak 26.8 puts an audience mapper's `included.client.audience` in a token only when a client of that name
    /// exists in the realm. The Dev Services container adds one of its own to the imported realm, so only the file
    /// itself can show that a deployed realm has it.
    @ParameterizedTest
    @MethodSource("registerRealmExports")
    void theRealm_hasABearerOnlyAsrServiceClient_soTheAudienceMappersHaveSomethingToName(Path file) {
        var asrService = client(read(file), AUDIENCE);

        assertThat(asrService.path("bearerOnly").asBoolean()).as("asr-service in %s", file).isTrue();
        assertThat(audienceMappers(asrService)).as("asr-service in %s", file).isEmpty();
    }

    /// Keycloak 26.8 refuses an Admin REST API call whose token lacks the audience the `kc-admin-api` scope adds, so
    /// asr-service's own Admin API account needs it as a default scope.
    @ParameterizedTest
    @MethodSource("registerRealmExports")
    void theAdminApiAccount_hasTheKcAdminApiScope(Path file) {
        assertThat(client(read(file), ADMIN_API_ACCOUNT).path("defaultClientScopes"))
                .as("%s in %s", ADMIN_API_ACCOUNT, file).extracting(JsonNode::asText).contains(ADMIN_API_SCOPE);
    }

    /// An export that lists its own client scopes imports only those, before Keycloak creates its built-in
    /// `kc-admin-api`, and a client naming the missing scope silently loses it.
    @ParameterizedTest
    @MethodSource("registerRealmExports")
    void aRealmListingItsClientScopes_definesKcAdminApi(Path file) {
        assertDefinesKcAdminApiWhenItListsClientScopes(read(file), file);
    }

    @Test
    void theKcAdminApiCheck_failsOnARealmListingItsScopesWithoutIt() {
        var realm = (ObjectNode) read(ModuleFiles.at(DEV_SERVICES_PARTICIPANT_REALM));
        var scopes = realm.withArray("clientScopes");
        for (var i = scopes.size() - 1; i >= 0; i--) {
            if (ADMIN_API_SCOPE.equals(scopes.get(i).path("name").asText())) {
                scopes.remove(i);
            }
        }

        assertThatThrownBy(() -> assertDefinesKcAdminApiWhenItListsClientScopes(realm, "mutated"))
                .isInstanceOf(AssertionError.class).hasMessageContaining("mutated");
    }

    private static void assertDefinesKcAdminApiWhenItListsClientScopes(JsonNode realm, Object file) {
        if (!realm.has("clientScopes")) {
            return;
        }
        var adminApiScope = StreamSupport.stream(realm.get("clientScopes").spliterator(), false)
                .filter(scope -> ADMIN_API_SCOPE.equals(scope.path("name").asText())).findFirst();
        assertThat(adminApiScope).as("the %s client scope in %s", ADMIN_API_SCOPE, file).isPresent();
        assertThat(adminApiScope.orElseThrow().path("protocolMappers"))
                .extracting(m -> m.path("protocolMapper").asText())
                .as("the %s mappers in %s", ADMIN_API_SCOPE, file).containsExactly("oidc-admin-api-audience-mapper");
    }

    @ParameterizedTest
    @MethodSource("registerRealmExports")
    void onlyTheCallers_carryTheAudience_andNoneOfThemTakesAPassword(Path file) {
        var realm = read(file);

        for (var client : realm.get("clients")) {
            var clientId = client.get("clientId").asText();
            if (!audienceMappers(client).isEmpty()) {
                assertThat(clientId).as("a client in %s that does not call asr-service", file).isIn(CALLERS);
                assertThat(client.path("directAccessGrantsEnabled").asBoolean())
                        .as("%s in %s takes a password grant", clientId, file).isFalse();
            }
        }
        assertThat(audienceMappers(client(realm, "admin-cli"))).as("admin-cli in %s", file).isEmpty();
        for (var scope : realm.path("clientScopes")) {
            assertThat(audienceMappers(scope))
                    .as("client scope %s in %s would hand the audience to every client using it",
                            scope.get("name").asText(), file)
                    .isEmpty();
        }
    }

    /// asr-service's Participant Realm tenant also accepts `external-claims-mapper` as an audience, for the claims
    /// mapper's own callback token. Keycloak names that client in `aud` for an audience mapper naming it and for a
    /// holder of one of its client roles, so neither may reach anyone but the client's own service account.
    @ParameterizedTest
    @MethodSource("registerRealmExports")
    void onlyTheClaimsMappersOwnServiceAccount_isGivenItsAudience(Path file) {
        assertOnlyTheClaimsMappersOwnServiceAccountIsGivenItsAudience(read(file), file);
    }

    /// The sweep above is the only guard keeping the second audience narrow, so it is shown to fail on a realm that
    /// lets a person's token name the claims mapper.
    @Test
    void theClaimsMapperAudienceSweep_failsOnAPersonHoldingOneOfItsClientRoles() {
        var realm = (ObjectNode) read(ModuleFiles.at(DEV_SERVICES_PARTICIPANT_REALM));
        var person = StreamSupport.stream(realm.path("users").spliterator(), false)
                .filter(user -> !user.path("username").asText().startsWith("service-account-")).findFirst()
                .orElseThrow();
        ((ObjectNode) person).withObject("clientRoles").putArray(CLAIMS_MAPPER).add("read-claims");

        assertThatThrownBy(() -> assertOnlyTheClaimsMappersOwnServiceAccountIsGivenItsAudience(realm, "mutated"))
                .isInstanceOf(AssertionError.class).hasMessageContaining("a holder of a " + CLAIMS_MAPPER + " role");
    }

    @Test
    void theClaimsMapperAudienceSweep_failsOnAnotherClientsAudienceMapperNamingIt() {
        var realm = (ObjectNode) read(ModuleFiles.at(DEV_SERVICES_PARTICIPANT_REALM));
        var mapper = ((ObjectNode) client(realm, "asr-frontend")).withArray("protocolMappers").addObject();
        mapper.put("protocolMapper", "oidc-audience-mapper").putObject("config")
                .put("included.custom.audience", CLAIMS_MAPPER).put("access.token.claim", "true");

        assertThatThrownBy(() -> assertOnlyTheClaimsMappersOwnServiceAccountIsGivenItsAudience(realm, "mutated"))
                .isInstanceOf(AssertionError.class).hasMessageContaining("asr-frontend in mutated");
    }

    private static void assertOnlyTheClaimsMappersOwnServiceAccountIsGivenItsAudience(JsonNode realm, Object file) {
        for (var client : realm.path("clients")) {
            assertThat(audienceMappers(client, CLAIMS_MAPPER)).as("%s in %s", client.get("clientId").asText(), file)
                    .isEmpty();
        }
        for (var scope : realm.path("clientScopes")) {
            assertThat(audienceMappers(scope, CLAIMS_MAPPER)).as("client scope %s in %s", scope.get("name"), file)
                    .isEmpty();
        }
        for (var user : realm.path("users")) {
            if (user.path("clientRoles").has(CLAIMS_MAPPER)) {
                assertThat(user.get("username").asText()).as("a holder of a %s role in %s", CLAIMS_MAPPER, file)
                        .isEqualTo("service-account-" + CLAIMS_MAPPER);
            }
        }
        for (var group : realm.path("groups")) {
            assertThat(group.path("clientRoles").has(CLAIMS_MAPPER)).as("group %s in %s", group.get("name"), file)
                    .isFalse();
        }
        for (var role : realm.path("roles").path("realm")) {
            assertThat(role.path("composites").path("client").has(CLAIMS_MAPPER))
                    .as("realm role %s in %s", role.get("name").asText(), file).isFalse();
        }
        realm.path("roles").path("client").forEach(roles -> roles.forEach(role -> assertThat(
                role.path("composites").path("client").has(CLAIMS_MAPPER))
                .as("client role %s in %s", role.get("name").asText(), file).isFalse()));
    }

    /// The realm's client named `clientId`. A missing `admin-cli` is an empty node, because the Admin Realm export
    /// declares none; any other missing client fails the test.
    private static JsonNode client(JsonNode realm, String clientId) {
        for (var client : realm.get("clients")) {
            if (clientId.equals(client.get("clientId").asText())) {
                return client;
            }
        }
        if ("admin-cli".equals(clientId)) {
            return MAPPER.createObjectNode();
        }
        throw new AssertionError("no client " + clientId);
    }

    private static List<JsonNode> audienceMappers(JsonNode container) {
        return audienceMappers(container, AUDIENCE);
    }

    private static List<JsonNode> audienceMappers(JsonNode container, String audienceName) {
        var mappers = new ArrayList<JsonNode>();
        for (var mapper : container.path("protocolMappers")) {
            var config = mapper.path("config");
            var audience = config.has("included.client.audience") ? config.get("included.client.audience")
                    : config.path("included.custom.audience");
            if ("oidc-audience-mapper".equals(mapper.path("protocolMapper").asText())
                    && audienceName.equals(audience.asText())) {
                mappers.add(config);
            }
        }
        return mappers;
    }

    private static JsonNode read(Path path) {
        try {
            return MAPPER.readTree(Files.readString(path));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
