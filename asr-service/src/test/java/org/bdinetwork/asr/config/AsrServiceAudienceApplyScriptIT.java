package org.bdinetwork.asr.config;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.bdinetwork.asr.testsupport.AccessTokens;
import org.bdinetwork.asr.testsupport.KeycloakAdmin;
import org.bdinetwork.asr.testsupport.KeycloakScripts;
import org.bdinetwork.asr.testsupport.KeycloakScripts.ScriptRun;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;

import com.fasterxml.jackson.databind.JsonNode;

import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.asr.testsupport.AccessTokens.audience;
import static org.bdinetwork.asr.testsupport.AccessTokens.claims;

/// A live realm predates the asr-service audience mappers and a realm import never updates it, so the apply script is
/// what reaches it: it adds the mapper where it is missing, and a second run changes nothing.
///
/// @implNote The test deletes the mappers to have something to apply, so it runs on a Keycloak of its own, importing the
///           checked-in realm files. On the DevServices Keycloak other test classes share, a token minted while the
///           mappers are gone would be refused by asr-service, which requires the audience. Outside Quarkus the Keycloak
///           admin client has no REST client to run on, so the admin API is called over plain HTTP.
@Tag("requires-database")
class AsrServiceAudienceApplyScriptIT {

    private static final String AUDIENCE = "asr-service";

    private static final String APPLY_SCRIPT = "../scripts/keycloak/apply-asr-service-audience-mappers.sh";

    /// The realm export's fixed id for the seeded administrator `anneke`.
    private static final String ANNEKE_ADMIN_SUB = "3b9e6d21-7f4a-4c85-a0d2-6e1f9b7c4a58";

    /// Realm to client: the two callers the apply script adds the mapper to.
    private static final Map<String, String> CALLERS = Map.of("asr-admin", "asr-admin-portal", "asr-participant",
            "external-claims-mapper");

    private static final String CLAIMS_MAPPER = "external-claims-mapper";

    private static final String ADMIN_API_ACCOUNT = "asr-service-admin";

    /// Realm to an Admin REST API read its `asr-service-admin` account holds the role for.
    private static final Map<String, String> ADMIN_API_PROBES = Map.of("asr-admin", "users?max=1", "asr-participant",
            "clients?max=1");

    private static final String ROLES_OK = "ok       asr-participant/external-claims-mapper roles are held by its own service account only";

    private static final String MAPPERS_OK = "ok       asr-participant has no audience mapper naming external-claims-mapper";

    /// An audience mapper that would put the claims mapper's audience in every token of its owner.
    private static final String CLAIMS_MAPPER_AUDIENCE_MAPPER = """
            {"name": "claims-mapper-audience", "protocol": "openid-connect", "protocolMapper": "oidc-audience-mapper",
             "config": {"included.client.audience": "external-claims-mapper", "access.token.claim": "true"}}""";

    @SuppressWarnings("NullAway.Init") // set in @BeforeAll
    private static GenericContainer<?> container;
    @SuppressWarnings("NullAway.Init") // set in @BeforeAll
    private static String keycloakUrl;

    @BeforeAll
    static void startOwnKeycloak() throws IOException {
        container = new GenericContainer<>(KeycloakAdmin.keycloakImage()).withExposedPorts(8080)
                .withEnv("KC_BOOTSTRAP_ADMIN_USERNAME", "admin").withEnv("KC_BOOTSTRAP_ADMIN_PASSWORD", "admin")
                .withCopyFileToContainer(realmFile("asr-participant-realm.json"),
                        "/opt/keycloak/data/import/asr-participant-realm.json")
                .withCopyFileToContainer(realmFile("asr-admin-realm.json"),
                        "/opt/keycloak/data/import/asr-admin-realm.json")
                .withCommand("start-dev", "--import-realm")
                .waitingFor(Wait.forHttp("/realms/asr-admin").forPort(8080)
                        .withStartupTimeout(Duration.ofMinutes(3)));
        container.start();
        keycloakUrl = "http://" + container.getHost() + ":" + container.getMappedPort(8080);
    }

    @AfterAll
    static void stopOwnKeycloak() {
        container.stop();
    }

    @Test
    void theApplyScript_addsTheMissingMappersToALiveRealm_andIsIdempotent() throws Exception {
        for (var caller : CALLERS.entrySet()) {
            var mappers = clientPath(caller.getKey(), caller.getValue()) + "/protocol-mappers/models/";
            KeycloakAdmin.admin(keycloakUrl, "DELETE",
                    mappers + audienceMapperIds(caller.getKey(), caller.getValue()).getFirst());
            // Keycloak 26.8 drops aud=asr-service from a token when the realm has no client of that name, so a live
            // realm without it is as broken as one without the mapper, and the script has to restore both.
            KeycloakAdmin.admin(keycloakUrl, "DELETE", clientPath(caller.getKey(), AUDIENCE));
        }

        var check = runApplyScript("--check");
        assertThat(check.exitCode()).as(check.output()).isEqualTo(3);
        assertThat(check.output()).contains("MISSING  asr-admin/asr-admin-portal",
                "MISSING  asr-participant/external-claims-mapper", "MISSING  asr-admin has no client asr-service",
                "MISSING  asr-participant has no client asr-service");

        var apply = runApplyScript();
        assertThat(apply.exitCode()).as(apply.output()).isZero();
        assertThat(apply.output()).contains("added    asr-admin/asr-admin-portal",
                "added    asr-participant/external-claims-mapper",
                "added    asr-admin now has the bearer-only client asr-service",
                "added    asr-participant now has the bearer-only client asr-service");

        var again = runApplyScript();
        assertThat(again.exitCode()).as(again.output()).isZero();
        assertThat(again.output()).doesNotContain("added");
        for (var caller : CALLERS.entrySet()) {
            assertThat(audienceMapperIds(caller.getKey(), caller.getValue())).as("%s", caller).hasSize(1);
        }
        assertThat(audience(claimsMapperToken())).contains(AUDIENCE);
        assertThat(audience(adminPortalExampleToken())).contains(AUDIENCE);
    }

    /// A live realm migrated to 26.8 has the `kc-admin-api` scope but gives it only to `admin-cli` and
    /// `security-admin-console`, so asr-service's own Admin API account is refused until the script attaches it.
    @Test
    void theApplyScript_givesTheAdminApiAccountTheKcAdminApiScope() throws Exception {
        for (var realm : ADMIN_API_PROBES.keySet()) {
            KeycloakAdmin.admin(keycloakUrl, "DELETE",
                    clientPath(realm, ADMIN_API_ACCOUNT) + "/default-client-scopes/" + adminApiScopeId(realm));
            assertThat(adminApiStatus(realm)).as("precondition: %s is refused without the scope", realm)
                    .isEqualTo(401);
        }

        var check = runApplyScript("--check");
        assertThat(check.exitCode()).as(check.output()).isEqualTo(3);
        assertThat(check.output()).contains("MISSING  asr-admin/asr-service-admin has no kc-admin-api scope",
                "MISSING  asr-participant/asr-service-admin has no kc-admin-api scope");

        var apply = runApplyScript();
        assertThat(apply.exitCode()).as(apply.output()).isZero();
        assertThat(apply.output()).contains("added    asr-admin/asr-service-admin now has the kc-admin-api scope",
                "added    asr-participant/asr-service-admin now has the kc-admin-api scope");
        for (var realm : ADMIN_API_PROBES.keySet()) {
            assertThat(adminApiStatus(realm)).as("%s after the script", realm).isEqualTo(200);
        }
    }

    @Test
    void theCheck_onTheImportedRealm_reportsOkForEveryCheck() throws Exception {
        var check = runApplyScript("--check");

        assertThat(check.exitCode()).as(check.output()).isZero();
        assertThat(check.output()).contains("ok       asr-admin/asr-admin-portal already carries aud=asr-service",
                "ok       asr-participant/external-claims-mapper already carries aud=asr-service", ROLES_OK, MAPPERS_OK)
                .doesNotContain("EXPOSED");
    }

    @Test
    void theCheck_namesAUserHoldingAClaimsMapperRole_andTheApplyModeLeavesTheGrant() throws Exception {
        KeycloakAdmin.admin(keycloakUrl, "POST", "/admin/realms/asr-participant/users",
                "{\"enabled\":true,\"email\":\"claims-reader@example.org\"}");
        var user = "/admin/realms/asr-participant/users/"
                + KeycloakAdmin
                        .admin(keycloakUrl, "GET",
                                "/admin/realms/asr-participant/users?exact=true&email=claims-reader@example.org")
                        .get(0)
                        .get("id")
                        .asText();
        try {
            var grant = user + "/role-mappings/clients/" + claimsMapperId();
            KeycloakAdmin.admin(keycloakUrl, "POST", grant, readClaimsRole());

            var apply = runApplyScript();
            assertThat(apply.exitCode()).as(apply.output()).isZero();
            assertThat(apply.output()).doesNotContain("EXPOSED");
            assertCheckReportsUntilRemoved(
                    "EXPOSED  asr-participant user claims-reader@example.org holds external-claims-mapper/read-claims",
                    () -> KeycloakAdmin.admin(keycloakUrl, "DELETE", grant, readClaimsRole()));
        } finally {
            KeycloakAdmin.admin(keycloakUrl, "DELETE", user);
        }
    }

    @Test
    void theCheck_namesAGroupHoldingAClaimsMapperRole() throws Exception {
        KeycloakAdmin.admin(keycloakUrl, "POST", "/admin/realms/asr-participant/groups",
                "{\"name\":\"claims-readers\"}");
        var group = "/admin/realms/asr-participant/groups/"
                + KeycloakAdmin
                        .admin(keycloakUrl, "GET",
                                "/admin/realms/asr-participant/groups?exact=true&search=claims-readers")
                        .get(0).get("id")
                        .asText();
        try {
            var grant = group + "/role-mappings/clients/" + claimsMapperId();
            KeycloakAdmin.admin(keycloakUrl, "POST", grant, readClaimsRole());

            assertCheckReportsUntilRemoved(
                    "EXPOSED  asr-participant group /claims-readers holds external-claims-mapper/read-claims",
                    () -> KeycloakAdmin.admin(keycloakUrl, "DELETE", grant, readClaimsRole()));
        } finally {
            KeycloakAdmin.admin(keycloakUrl, "DELETE", group);
        }
    }

    @Test
    void theCheck_namesTheDefaultRoleWhenItIncludesAClaimsMapperRole() throws Exception {
        var composites = "/admin/realms/asr-participant/roles/default-roles-asr-participant/composites";
        KeycloakAdmin.admin(keycloakUrl, "POST", composites, readClaimsRole());

        assertCheckReportsUntilRemoved(
                "EXPOSED  asr-participant default role default-roles-asr-participant includes external-claims-mapper/read-claims",
                () -> KeycloakAdmin.admin(keycloakUrl, "DELETE", composites, readClaimsRole()));
    }

    @Test
    void theCheck_namesAClientRoleCompositeIncludingAClaimsMapperRole() throws Exception {
        var roles = clientPath("asr-participant", "asr-frontend") + "/roles";
        KeycloakAdmin.admin(keycloakUrl, "POST", roles, "{\"name\":\"claims-bundle\"}");
        var bundle = roles + "/claims-bundle";
        try {
            KeycloakAdmin.admin(keycloakUrl, "POST", bundle + "/composites", readClaimsRole());

            assertCheckReportsUntilRemoved(
                    "EXPOSED  asr-participant client role asr-frontend/claims-bundle includes external-claims-mapper/read-claims",
                    () -> KeycloakAdmin.admin(keycloakUrl, "DELETE", bundle + "/composites", readClaimsRole()));
        } finally {
            KeycloakAdmin.admin(keycloakUrl, "DELETE", bundle);
        }
    }

    @Test
    void theCheck_namesAClientWithAnAudienceMapperNamingTheClaimsMapper_andTheApplyModeLeavesIt() throws Exception {
        var mappers = clientPath("asr-participant", "asr-frontend") + "/protocol-mappers/models";
        KeycloakAdmin.admin(keycloakUrl, "POST", mappers, CLAIMS_MAPPER_AUDIENCE_MAPPER);
        try {
            var apply = runApplyScript();
            assertThat(apply.exitCode()).as(apply.output()).isZero();
            assertThat(claimsMapperAudienceMapperId(mappers)).as("the apply mode removes nothing").isNotEmpty();
            assertCheckReportsUntilRemoved(
                    "EXPOSED  asr-participant client asr-frontend has an audience mapper naming external-claims-mapper",
                    () -> deleteClaimsMapperAudienceMapper(mappers));
        } finally {
            deleteClaimsMapperAudienceMapper(mappers);
        }
    }

    @Test
    void theCheck_namesAClientScopeWithAnAudienceMapperNamingTheClaimsMapper() throws Exception {
        var scope = "";
        for (var candidate : KeycloakAdmin.admin(keycloakUrl, "GET", "/admin/realms/asr-participant/client-scopes")) {
            if ("profile".equals(candidate.path("name").asText())) {
                scope = candidate.get("id").asText();
            }
        }
        var mappers = "/admin/realms/asr-participant/client-scopes/" + scope + "/protocol-mappers/models";
        KeycloakAdmin.admin(keycloakUrl, "POST", mappers, CLAIMS_MAPPER_AUDIENCE_MAPPER);
        try {
            assertCheckReportsUntilRemoved(
                    "EXPOSED  asr-participant client scope profile has an audience mapper naming external-claims-mapper",
                    () -> deleteClaimsMapperAudienceMapper(mappers));
        } finally {
            deleteClaimsMapperAudienceMapper(mappers);
        }
    }

    private interface AdminCall {
        void run() throws IOException, InterruptedException;
    }

    /// `--check` fails naming `offender` while it is present, and passes again once `remove` has taken it away.
    private static void assertCheckReportsUntilRemoved(String offender, AdminCall remove)
            throws IOException, InterruptedException {
        ScriptRun exposed;
        try {
            exposed = runApplyScript("--check");
        } catch (IOException | InterruptedException | RuntimeException e) {
            remove.run();
            throw e;
        }
        remove.run();
        var clean = runApplyScript("--check");

        assertThat(exposed.exitCode()).as(exposed.output()).isEqualTo(4);
        assertThat(exposed.output()).contains(offender);
        assertThat(clean.exitCode()).as(clean.output()).isZero();
        assertThat(clean.output()).contains(ROLES_OK, MAPPERS_OK).doesNotContain("EXPOSED");
    }

    private static String claimsMapperId() throws IOException, InterruptedException {
        var path = clientPath("asr-participant", CLAIMS_MAPPER);
        return path.substring(path.lastIndexOf('/') + 1);
    }

    /// The claims mapper's `read-claims` role, as the one-element array the role-mapping endpoints take.
    private static String readClaimsRole() throws IOException, InterruptedException {
        return "[" + KeycloakAdmin.admin(keycloakUrl, "GET",
                clientPath("asr-participant", CLAIMS_MAPPER) + "/roles/read-claims") + "]";
    }

    /// Deletes the audience mapper naming the claims mapper from `mappers`, if one is there.
    private static void deleteClaimsMapperAudienceMapper(String mappers) throws IOException, InterruptedException {
        var id = claimsMapperAudienceMapperId(mappers);
        if (!id.isEmpty()) {
            KeycloakAdmin.admin(keycloakUrl, "DELETE", mappers + "/" + id);
        }
    }

    private static String claimsMapperAudienceMapperId(String mappers) throws IOException, InterruptedException {
        for (var mapper : KeycloakAdmin.admin(keycloakUrl, "GET", mappers)) {
            if (CLAIMS_MAPPER.equals(mapper.path("config").path("included.client.audience").asText())) {
                return mapper.get("id").asText();
            }
        }
        return "";
    }

    private static MountableFile realmFile(String name) {
        return MountableFile.forHostPath(ModuleFiles.at("src/dev-services/keycloak/" + name));
    }

    private static ScriptRun runApplyScript(String... arguments) throws IOException, InterruptedException {
        return KeycloakScripts.run(APPLY_SCRIPT,
                Map.of("KEYCLOAK_URL", keycloakUrl, "KC_ADMIN_TOKEN", KeycloakAdmin.adminToken(keycloakUrl)),
                List.of(arguments));
    }

    /// The admin API path of the realm's client named `clientId`.
    private static String clientPath(String realm, String clientId) throws IOException, InterruptedException {
        var clients = KeycloakAdmin.admin(keycloakUrl, "GET", "/admin/realms/" + realm + "/clients?clientId="
                + URLEncoder.encode(clientId, StandardCharsets.UTF_8));
        return "/admin/realms/" + realm + "/clients/" + clients.get(0).get("id").asText();
    }

    private static List<String> audienceMapperIds(String realm, String clientId)
            throws IOException, InterruptedException {
        var ids = new ArrayList<String>();
        for (var mapper : KeycloakAdmin.admin(keycloakUrl, "GET",
                clientPath(realm, clientId) + "/protocol-mappers/models")) {
            if ("oidc-audience-mapper".equals(mapper.path("protocolMapper").asText())
                    && AUDIENCE.equals(mapper.path("config").path("included.client.audience").asText())) {
                ids.add(mapper.get("id").asText());
            }
        }
        return ids;
    }

    /// The claims mapper's service-account token, decoded.
    private static JsonNode claimsMapperToken() throws IOException, InterruptedException {
        return claims(
                AccessTokens.clientCredentials(keycloakUrl, "asr-participant", "external-claims-mapper", "secret"));
    }

    /// Keycloak's own example access token of the admin portal for `anneke`: the same mappers, without a browser.
    private static JsonNode adminPortalExampleToken() throws IOException, InterruptedException {
        var claims = KeycloakAdmin.admin(keycloakUrl, "GET", clientPath("asr-admin", "asr-admin-portal")
                + "/evaluate-scopes/generate-example-access-token?scope=openid&userId="
                + URLEncoder.encode(ANNEKE_ADMIN_SUB, StandardCharsets.UTF_8));
        assertThat(claims.path("azp").asText()).as("precondition: the token is the admin portal's")
                .isEqualTo("asr-admin-portal");
        return claims;
    }

    private static String adminApiScopeId(String realm) throws IOException, InterruptedException {
        for (var scope : KeycloakAdmin.admin(keycloakUrl, "GET", "/admin/realms/" + realm + "/client-scopes")) {
            if ("kc-admin-api".equals(scope.path("name").asText())) {
                return scope.get("id").asText();
            }
        }
        throw new AssertionError("realm " + realm + " has no kc-admin-api scope");
    }

    /// The status of the realm's Admin API probe called as `asr-service-admin`, unasserted: a refusal is a result here.
    private static int adminApiStatus(String realm) throws IOException, InterruptedException {
        var token = AccessTokens.clientCredentials(keycloakUrl, realm, ADMIN_API_ACCOUNT, "secret");
        var request = HttpRequest.newBuilder(
                URI.create(keycloakUrl + "/admin/realms/" + realm + "/" + ADMIN_API_PROBES.get(realm)))
                .header("Authorization", "Bearer " + token).GET().build();
        try (var client = HttpClient.newHttpClient()) {
            return client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
        }
    }
}
