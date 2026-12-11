package org.bdinetwork.asr.config;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import org.bdinetwork.asr.testsupport.AccessTokens;
import org.bdinetwork.asr.testsupport.KeycloakAdmin;
import org.bdinetwork.asr.testsupport.KeycloakConfigCli;
import org.bdinetwork.asr.testsupport.KeycloakConfigCli.RemoteState;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.bdinetwork.asr.testsupport.RealmExports;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.junit.jupiter.api.condition.EnabledIf;
import org.junit.jupiter.api.io.TempDir;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.dataformat.yaml.YAMLMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// The realm structure files under `keycloak/realms/` (TDR-INLANDBASE-0090), applied by keycloak-config-cli (kcc) to a
/// real Keycloak. The file-rule tests read only the files and the chart metadata; every other claim is about what a real
/// Keycloak holds after a real kcc container ran, so nothing there is stubbed.
///
/// @implNote The tests share one Keycloak and run in order: the first kcc run, its equivalence to the realms imported
///           from the interim JSON, the objects the test creates and the drift it introduces through the admin API
///           before the second run, the second run, and the assertions the apply scripts carry. The acc selection, which
///           has no `dev-only/` file, and the grant a file drops each get a Keycloak of their own. Keycloak is the image
///           of `quarkus.keycloak.devservices.image-name`, kcc the one of [KeycloakConfigCli#IMAGE]. Secrets are fixed
///           test values: the files hold none and `env/dev.yaml` only non-secret ones.
@Tag("requires-database")
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
@EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
class KeycloakConfigCliRealmIT {

    private static final Path REALM_FILES = ModuleFiles.at("../keycloak/realms");
    private static final Path INTERIM_DEV = ModuleFiles.at("../infrastructure/azure-cluster/envs/dev/keycloak/realms");
    private static final Path INTERIM_EHERKENNING_SIM = ModuleFiles
            .at("../infrastructure/azure-cluster/keycloak/realms/eherkenning-sim-realm.json");
    private static final List<String> REALMS = List.of("asr-participant", "asr-admin", "eherkenning-sim");
    private static final String AUDIENCE = "asr-service";
    private static final String CLAIMS_MAPPER = "external-claims-mapper";
    private static final String ADMIN_API_ACCOUNT = "asr-service-admin";
    private static final String ADMIN_API_SCOPE = "kc-admin-api";
    private static final Pattern ENV_VARIABLE = Pattern.compile("\\$\\(env:([A-Z0-9_]+)\\)");
    private static final Pattern COMMENTED_EXCLUDED_KEY = Pattern.compile("(?m)^\\s*#\\s*organizations\\s*:");
    private static final String SERVICE_ACCOUNT_PREFIX = "service-account-";
    private static final String REALM_MANAGEMENT = "realm-management";
    private static final String SYSTEM_ACCOUNT_ROLE = "view-events";
    private static final Set<String> USER_KEYS = Set.of("username", "enabled", "serviceAccountClientId",
            "clientRoles");
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final YAMLMapper YAML = new YAMLMapper();

    /// The only users the files hold, per realm: the role grants of a service account of a client the file defines, as
    /// the client roles each holds.
    private static final Map<String, Map<String, Map<String, Set<String>>>> EXPECTED_GRANTS = Map.of(
            "asr-participant", Map.of(
                    SERVICE_ACCOUNT_PREFIX + ADMIN_API_ACCOUNT, Map.of(REALM_MANAGEMENT, Set.of("view-events",
                            "manage-users", "view-realm", "manage-realm", "manage-clients", "view-clients")),
                    SERVICE_ACCOUNT_PREFIX + CLAIMS_MAPPER, Map.of(CLAIMS_MAPPER, Set.of("read-claims"))),
            "asr-admin", Map.of(
                    SERVICE_ACCOUNT_PREFIX + ADMIN_API_ACCOUNT,
                    Map.of(REALM_MANAGEMENT, Set.of("view-users", "manage-users"))));

    /// The variables that carry secrets: the files name them, no file holds a value, and `env/dev.yaml` is silent.
    private static final Set<String> SECRET_VARIABLES = Set.of("ASR_FRONTEND_CLIENT_SECRET",
            "EXTERNAL_CLAIMS_MAPPER_CLIENT_SECRET", "ASR_SERVICE_ADMIN_CLIENT_SECRET", "QUARKUS_APP_CLIENT_SECRET",
            "ASR_ADMIN_PORTAL_CLIENT_SECRET", "ASR_ADMIN_REALM_SERVICE_ADMIN_CLIENT_SECRET", "MAILPIT_SMTP_USER",
            "MAILPIT_SMTP_PASSWORD", "EHERKENNING_SIM_CLIENT_SECRET");

    /// The keys that hold a credential wherever they appear; the SMTP login `user` is checked under `smtpServer` only.
    private static final Set<String> SECRET_KEYS = Set.of("secret", "clientSecret", "password");

    /// The test's own stand-ins for the secret store.
    private static final Map<String, String> TEST_SECRETS = fixedSecrets();

    @SuppressWarnings("NullAway.Init") // set in @BeforeAll
    private static Network network;
    @SuppressWarnings("NullAway.Init") // set in @BeforeAll
    private static GenericContainer<?> keycloak;
    @SuppressWarnings("NullAway.Init") // set in @BeforeAll
    private static String keycloakUrl;
    @SuppressWarnings("NullAway.Init") // set in @BeforeAll
    private static Map<String, String> variables;

    /// Per realm, the normalized export after the first kcc run.
    private static final Map<String, String> FIRST_EXPORTS = new HashMap<>();
    private static @Nullable AsrObjects asrObjects;

    @TempDir
    @SuppressWarnings("NullAway.Init") // injected by JUnit
    Path workDirectory;

    @BeforeAll
    static void startKeycloak() throws IOException {
        network = Network.newNetwork();
        keycloak = newKeycloak(network, List.of());
        keycloak.start();
        keycloakUrl = urlOf(keycloak);
        var environment = KeycloakConfigCli.environmentFile(REALM_FILES.resolve("env/dev.yaml"));
        var merged = new HashMap<>(environment.variables());
        merged.putAll(TEST_SECRETS);
        variables = Map.copyOf(merged);
    }

    @AfterAll
    static void stopKeycloak() {
        keycloak.stop();
        network.close();
    }

    // --- the files ----------------------------------------------------------------------------------------------

    @Test
    @Order(1)
    void theRealmFiles_areExactlyTheFourStructureFiles_andFollowTheStructureRules() throws Exception {
        assertThat(realmFilePaths()).containsExactlyInAnyOrder("asr-participant.yaml", "asr-admin.yaml",
                "dev-only/eherkenning-sim.yaml", "dev-only/asr-participant-eherkenning-sim-idp.yaml");

        var violations = new ArrayList<String>();
        for (var name : realmFilePaths()) {
            var text = Files.readString(REALM_FILES.resolve(name));
            var realm = YAML.readTree(text);
            if (COMMENTED_EXCLUDED_KEY.matcher(text).find()) {
                violations.add(name + " has a commented-out organizations key");
            }
            if (realm.has("organizations")) {
                violations.add(name + " has an organizations key");
            }
            var serviceAccountClients = new HashSet<String>();
            for (var client : realm.path("clients")) {
                if (client.path("serviceAccountsEnabled").asBoolean()) {
                    serviceAccountClients.add(client.path("clientId").asText());
                }
            }
            var usernames = new HashSet<String>();
            for (var user : realm.path("users")) {
                var username = user.path("username").asText();
                if (!usernames.add(username)) {
                    violations.add(name + " has the user " + username + " more than once");
                }
                var keys = new TreeSet<String>();
                user.properties().forEach(entry -> keys.add(entry.getKey()));
                if (!USER_KEYS.containsAll(keys)) {
                    violations.add(name + " has the user " + username + " with keys beyond " + USER_KEYS + ": " + keys);
                }
                var clientId = username.startsWith(SERVICE_ACCOUNT_PREFIX)
                        ? username.substring(SERVICE_ACCOUNT_PREFIX.length())
                        : "";
                if (!user.path("serviceAccountClientId").asText().equals(clientId)) {
                    violations.add(name + " has the user " + username + " whose serviceAccountClientId differs");
                }
                if (!serviceAccountClients.contains(clientId) || RealmExports.isExcludedClient(clientId)) {
                    violations.add(name + " has the user " + username
                            + ", which is not the service account of a service-account client the file defines");
                }
            }
            realm.path("roles").path("client").properties().forEach(entry -> {
                if (RealmExports.isExcludedClient(entry.getKey())) {
                    violations.add(name + " has roles of the client " + entry.getKey());
                }
            });
            for (var client : realm.path("clients")) {
                if (RealmExports.isExcludedClient(client.path("clientId").asText())) {
                    violations.add(name + " has the client " + client.path("clientId").asText());
                }
            }
            if (realm.path("components").has("org.keycloak.keys.KeyProvider")) {
                violations.add(name + " has a KeyProvider component");
            }
            literalSecrets(realm, name, violations);
            for (var devHost : List.of("inlandbase.com", ".svc", "asr-dev", "mailpit-dev", "asr.dev")) {
                if (text.contains(devHost)) {
                    violations.add(name + " holds the literal dev host " + devHost);
                }
            }
        }
        assertThat(violations).as("structure rule violations").isEmpty();
        for (var name : realmFilePaths()) {
            var realm = YAML.readTree(Files.readString(REALM_FILES.resolve(name)));
            assertThat(fileGrants(realm)).as("users of %s", name)
                    .isEqualTo(name.startsWith("dev-only/") ? Map.of()
                            : EXPECTED_GRANTS.getOrDefault(realm.path("realm").asText(), Map.of()));
        }

        var participant = YAML.readTree(Files.readString(REALM_FILES.resolve("asr-participant.yaml")));
        assertThat(participant.has("identityProviders")).as("asr-participant.yaml identityProviders").isFalse();
        assertThat(participant.has("identityProviderMappers")).as("asr-participant.yaml identityProviderMappers")
                .isFalse();
        var idp = YAML
                .readTree(Files.readString(REALM_FILES.resolve("dev-only/asr-participant-eherkenning-sim-idp.yaml")));
        var idpKeys = new TreeSet<String>();
        idp.properties().forEach(entry -> idpKeys.add(entry.getKey()));
        assertThat(idpKeys).containsExactly("identityProviderMappers", "identityProviders", "realm");
    }

    @Test
    @Order(2)
    void theVariablesTheFilesUse_areTheSecretsAndTheDevEnvironmentFile_andNothingElse() throws Exception {
        var used = new TreeSet<String>();
        for (var name : realmFilePaths()) {
            var matcher = ENV_VARIABLE.matcher(Files.readString(REALM_FILES.resolve(name)));
            while (matcher.find()) {
                used.add(matcher.group(1));
            }
        }
        var environment = KeycloakConfigCli.environmentFile(REALM_FILES.resolve("env/dev.yaml"));

        var nonSecret = new TreeSet<>(used);
        nonSecret.removeAll(SECRET_VARIABLES);
        assertThat(environment.variables().keySet()).as("env/dev.yaml variables").containsExactlyInAnyOrderElementsOf(
                nonSecret);
        assertThat(environment.variables().keySet()).as("secrets in env/dev.yaml").doesNotContainAnyElementsOf(
                SECRET_VARIABLES);
        assertThat(used).as("secret variables the files use").containsAll(SECRET_VARIABLES);
    }

    @Test
    @Order(3)
    void theKeycloakUnderTest_isTheVersionTheChartDeploys() throws Exception {
        var image = KeycloakAdmin.keycloakImage();
        var chart = YAML.readTree(Files.readString(ModuleFiles.at("../charts/bdi-keycloak/Chart.yaml")));

        assertThat(image.substring(image.lastIndexOf(':') + 1)).as("Keycloak image tag of %s", image)
                .isEqualTo(chart.path("appVersion").asText());
    }

    // --- the first run ------------------------------------------------------------------------------------------

    @Test
    @Order(4)
    void theFirstRun_appliesEveryFileWithoutError() throws Exception {
        var run = KeycloakConfigCli.run(network, realmFiles(true), variables, RemoteState.ON);

        assertThat(run.exitCode()).as(run.logs()).isZero();
        for (var realm : REALMS) {
            FIRST_EXPORTS.put(realm, RealmExports.normalizedExport(keycloakUrl, realm));
        }
    }

    @Test
    @Order(5)
    void theRealmsKccApplied_equalTheRealmsImportedFromTheInterimJson() throws Exception {
        var imports = Files.createDirectory(workDirectory.resolve("interim"));
        writeWithoutExcludedSections(INTERIM_DEV.resolve("asr-participant-realm.json"),
                imports.resolve("asr-participant-realm.json"));
        writeWithoutExcludedSections(INTERIM_DEV.resolve("asr-admin-realm.json"),
                imports.resolve("asr-admin-realm.json"));
        writeWithoutExcludedSections(INTERIM_EHERKENNING_SIM, imports.resolve("eherkenning-sim-realm.json"));
        var reference = newKeycloak(null, List.of(imports.resolve("asr-participant-realm.json"),
                imports.resolve("asr-admin-realm.json"), imports.resolve("eherkenning-sim-realm.json")));
        reference.withCommand("start-dev", "--import-realm");
        reference.withEnv(TEST_SECRETS);
        try (reference) {
            reference.start();
            var differences = new ArrayList<String>();
            for (var realm : REALMS) {
                var imported = RealmExports.comparableExport(urlOf(reference), realm);
                var applied = RealmExports.comparableExport(keycloakUrl, realm);
                if (!imported.equals(applied)) {
                    differences.add(realm + ":\n" + RealmExports.diff(imported, applied));
                }
            }
            for (var realm : List.of("asr-participant", "asr-admin")) {
                var interim = JSON.readTree(Files.readString(INTERIM_DEV.resolve(realm + "-realm.json")));
                for (var user : interim.path("users")) {
                    var clientId = user.path("serviceAccountClientId").asText("");
                    if (clientId.isEmpty() || RealmExports.isExcludedClient(clientId)) {
                        continue;
                    }
                    var username = user.path("username").asText();
                    var imported = clientGrants(urlOf(reference), realm, username);
                    var applied = clientGrants(keycloakUrl, realm, username);
                    if (!imported.equals(applied)) {
                        differences.add(realm + " role grants of " + username + ": imported " + imported
                                + ", kcc applied " + applied);
                    }
                }
            }
            assertThat(differences).as("realm kcc applied (actual) against realm imported from interim JSON (expected)")
                    .isEmpty();
        }
    }

    // --- between the runs, and the second run -------------------------------------------------------------------

    @Test
    @Order(6)
    void theSecondRun_changesNothing_sparesWhatAsrCreated_andCorrectsDrift() throws Exception {
        var asr = AsrObjects.create();
        asrObjects = asr;
        removeAudienceMapper("asr-admin", "asr-admin-portal");
        setRegistrationEmailAsUsername("asr-admin", false);

        var run = KeycloakConfigCli.run(network, realmFiles(true), variables, RemoteState.ON);

        assertThat(run.exitCode()).as(run.logs()).isZero();
        assertThat(asr.present()).as("what ASR created, after the second run").containsExactlyInAnyOrderElementsOf(
                asr.all());
        assertThat(clientGrants(keycloakUrl, "asr-participant", SERVICE_ACCOUNT_PREFIX + asr.clientId()))
                .as("client roles of the service account of the system client, which no file grants")
                .isEqualTo(Map.of(REALM_MANAGEMENT, Set.of(SYSTEM_ACCOUNT_ROLE)));
        assertThat(audienceMapperIds("asr-admin", "asr-admin-portal")).as("audience mapper restored").hasSize(1);
        assertThat(realm("asr-admin").path("registrationEmailAsUsername").asBoolean())
                .as("registrationEmailAsUsername restored").isTrue();
        for (var realm : REALMS) {
            var after = RealmExports.normalizedExport(keycloakUrl, realm);
            assertThat(after).as("%s export after the second run: differences\n%s", realm,
                    RealmExports.diff(FIRST_EXPORTS.get(realm), after)).isEqualTo(FIRST_EXPORTS.get(realm));
        }
        var participant = JSON.readTree(
                KeycloakAdmin.admin(keycloakUrl, "POST", "/admin/realms/asr-participant/partial-export", "")
                        .toString());
        assertThat(participant.path("identityProviders")).as("the IdP of the second participant file").hasSize(1);
        assertThat(participant.path("identityProviderMappers")).as("its mappers").hasSize(4);
    }

    // --- what the apply scripts asserted ------------------------------------------------------------------------

    @Test
    @Order(7)
    void afterAKccRun_theRealmPropertiesTheApplyScriptsEnforced_hold() throws Exception {
        var asr = asrObjects;
        assertThat(asr).as("the objects of the second-run test").isNotNull();

        for (var realm : List.of("asr-participant", "asr-admin")) {
            assertThat(realm(realm).path("registrationEmailAsUsername").asBoolean())
                    .as("registrationEmailAsUsername of %s", realm).isTrue();
        }
        assertThat(realm("eherkenning-sim").path("registrationEmailAsUsername").asBoolean())
                .as("registrationEmailAsUsername of eherkenning-sim, which no file sets").isFalse();

        assertThat(audienceMapperIds("asr-admin", "asr-admin-portal")).as("asr-admin/asr-admin-portal").hasSize(1);
        assertThat(audienceMapperIds("asr-participant", CLAIMS_MAPPER)).as("asr-participant/" + CLAIMS_MAPPER)
                .hasSize(1);
        for (var realm : List.of("asr-participant", "asr-admin")) {
            var audienceClient = client(realm, AUDIENCE);
            assertThat(audienceClient.path("bearerOnly").asBoolean()).as("%s/%s is bearer-only", realm, AUDIENCE)
                    .isTrue();
        }

        for (var probe : List.of(
                new AdminApiProbe("asr-admin", "ASR_ADMIN_REALM_SERVICE_ADMIN_CLIENT_SECRET",
                        "users?max=1"),
                new AdminApiProbe("asr-participant", "ASR_SERVICE_ADMIN_CLIENT_SECRET",
                        "clients?max=1"))) {
            assertThat(defaultScopes(probe.realm(), ADMIN_API_ACCOUNT))
                    .as("%s/%s default scopes", probe.realm(), ADMIN_API_ACCOUNT).contains(ADMIN_API_SCOPE);
            assertThat(adminApiStatus(probe)).as("%s admin API probe", probe.realm()).isEqualTo(200);
        }

        for (var realm : List.of("asr-participant", "asr-admin")) {
            for (var entry : EXPECTED_GRANTS.getOrDefault(realm, Map.of()).entrySet()) {
                assertThat(clientGrants(keycloakUrl, realm, entry.getKey()))
                        .as("client roles of %s/%s after the kcc run", realm, entry.getKey())
                        .isEqualTo(entry.getValue());
            }
        }

        var participantScopes = new HashSet<String>();
        KeycloakAdmin.admin(keycloakUrl, "GET", "/admin/realms/asr-participant/client-scopes")
                .forEach(scope -> participantScopes.add(scope.path("name").asText()));
        assertThat(participantScopes).as("asr-participant client scopes").contains("legal_identifiers")
                .doesNotContain("external-claims");

        var claimsMapperToken = AccessTokens.clientCredentials(keycloakUrl, "asr-participant", CLAIMS_MAPPER,
                variables.get("EXTERNAL_CLAIMS_MAPPER_CLIENT_SECRET"));
        assertThat(AccessTokens.audience(claimsMapperToken)).as("aud of the " + CLAIMS_MAPPER + " token")
                .contains(AUDIENCE);
        var adminPortalClient = client("asr-admin", "asr-admin-portal");
        var example = KeycloakAdmin.admin(keycloakUrl, "GET",
                "/admin/realms/asr-admin/clients/" + adminPortalClient.get("id").asText()
                        + "/evaluate-scopes/generate-example-access-token?scope=openid&userId="
                        + URLEncoder.encode(asr.adminUserId(), StandardCharsets.UTF_8));
        assertThat(example.path("azp").asText()).as("the example token is the admin portal's")
                .isEqualTo("asr-admin-portal");
        assertThat(AccessTokens.audience(example)).as("aud of the asr-admin-portal example token")
                .contains(AUDIENCE);
    }

    // --- acc's selection ----------------------------------------------------------------------------------------

    @Test
    @Order(8)
    void accSelection_withoutDevOnlyFiles_hasNoEherkenningSimRealmAndNoIdp() throws Exception {
        try (var accNetwork = Network.newNetwork(); var accKeycloak = newKeycloak(accNetwork, List.of())) {
            accKeycloak.start();
            var url = urlOf(accKeycloak);

            var run = KeycloakConfigCli.run(accNetwork, realmFiles(false), variables, RemoteState.ON);

            assertThat(run.exitCode()).as(run.logs()).isZero();
            assertThat(realmStatus(url, "eherkenning-sim")).as("GET /admin/realms/eherkenning-sim").isEqualTo(404);
            var participant = KeycloakAdmin.admin(url, "POST", "/admin/realms/asr-participant/partial-export", "");
            assertThat(participant.path("identityProviders")).as("identity providers of asr-participant").isEmpty();
            assertThat(participant.path("identityProviderMappers")).as("identity provider mappers of asr-participant")
                    .isEmpty();
        }
    }

    // --- keys only newer kcc accepts ----------------------------------------------------------------------------

    @Test
    @Order(9)
    void theRealmKeysOnlyNewerKccAccepts_holdTheExportsValueInTheFilesAndInTheKccAppliedRealm() throws Exception {
        var file = YAML.readTree(Files.readString(REALM_FILES.resolve("asr-participant.yaml")));
        var exported = JSON.readTree(Files.readString(interimRealmJson("asr-participant")));
        var applied = realm("asr-participant");
        for (var key : List.of("maxSecondaryAuthFailures", "scimApiEnabled")) {
            assertThat(exported.has(key)).as("%s in the interim export", key).isTrue();
            assertThat(file.path(key)).as("asr-participant.yaml: %s", key).isEqualTo(exported.path(key));
            assertThat(applied.path(key)).as("%s in the kcc-applied asr-participant", key)
                    .isEqualTo(exported.path(key));
        }
    }

    private static Path interimRealmJson(String realmName) {
        return "eherkenning-sim".equals(realmName) ? INTERIM_EHERKENNING_SIM
                : INTERIM_DEV.resolve(realmName + "-realm.json");
    }

    // --- a grant the file drops ---------------------------------------------------------------------------------

    /// TDR-INLANDBASE-0090 relies on kcc taking a client role off a service account once the file no longer grants it,
    /// so that narrowing a grant in the files narrows it in Keycloak. A file can drop a grant three ways: an emptied
    /// role list, a deleted client key, a deleted `users` entry; each is applied after a run of the real files restored
    /// the grant. The first two revoke it; the third does not, which is why TDR-INLANDBASE-0090 forbids it. Runs on a
    /// Keycloak of its own, over copies of the files.
    @Test
    @Order(10)
    void aSecondRun_removesAGrantTheFileNoLongerLists_butNotOneWhoseUserEntryIsGone() throws Exception {
        var account = SERVICE_ACCOUNT_PREFIX + CLAIMS_MAPPER;
        var drops = new LinkedHashMap<String, Consumer<ArrayNode>>();
        drops.put("emptied role list", users -> users.forEach(user -> {
            if (account.equals(user.path("username").asText())) {
                ((ObjectNode) user.path("clientRoles")).putArray(CLAIMS_MAPPER);
            }
        }));
        drops.put("deleted client key", users -> users.forEach(user -> {
            if (account.equals(user.path("username").asText())) {
                ((ObjectNode) user.path("clientRoles")).remove(CLAIMS_MAPPER);
            }
        }));
        drops.put("deleted users entry", users -> {
            for (var i = users.size() - 1; i >= 0; i--) {
                if (account.equals(users.get(i).path("username").asText())) {
                    users.remove(i);
                }
            }
        });
        try (var ownNetwork = Network.newNetwork(); var ownKeycloak = newKeycloak(ownNetwork, List.of())) {
            ownKeycloak.start();
            var url = urlOf(ownKeycloak);
            var kept = new ArrayList<String>();
            for (var drop : drops.entrySet()) {
                var real = KeycloakConfigCli.run(ownNetwork, realmFiles(false), variables, RemoteState.ON);

                assertThat(real.exitCode()).as(real.logs()).isZero();
                assertThat(clientGrants(url, "asr-participant", account))
                        .as("client roles of %s after the real files, before the %s", account, drop.getKey())
                        .isEqualTo(Map.of(CLAIMS_MAPPER, Set.of("read-claims")));

                var copies = Files.createDirectory(workDirectory.resolve(drop.getKey().replace(' ', '-')));
                var files = new ArrayList<Path>();
                for (var file : realmFiles(false)) {
                    var copy = copies.resolve(file.getFileName().toString());
                    var realm = YAML.readTree(Files.readString(file));
                    if (realm.path("users") instanceof ArrayNode users) {
                        drop.getValue().accept(users);
                    }
                    Files.writeString(copy, YAML.writeValueAsString(realm));
                    files.add(copy);
                }

                var dropped = KeycloakConfigCli.run(ownNetwork, files, variables, RemoteState.ON);

                assertThat(dropped.exitCode()).as(dropped.logs()).isZero();
                if (clientGrants(url, "asr-participant", account).getOrDefault(CLAIMS_MAPPER, Set.of())
                        .contains("read-claims")) {
                    kept.add(drop.getKey());
                }
            }
            // kcc acts only on the users a file names, so a deleted entry leaves its grants in place: TDR-INLANDBASE-0090 says to
            // empty the role lists instead. Should a kcc release revoke there too, this fails and the TDR can relax.
            assertThat(kept).as("ways of dropping read-claims from %s after which Keycloak still holds it", account)
                    .containsExactly("deleted users entry");
        }
    }

    // --- files --------------------------------------------------------------------------------------------------

    /// The realm files relative to `keycloak/realms/`: every `.yaml` file, `env/` excluded.
    private static List<String> realmFilePaths() throws IOException {
        try (Stream<Path> files = Files.walk(REALM_FILES)) {
            return files.filter(Files::isRegularFile).map(file -> REALM_FILES.relativize(file).toString())
                    .filter(name -> name.endsWith(".yaml") && !name.startsWith("env/")).sorted().toList();
        }
    }

    /// The file set kcc is given: every realm file, and the `dev-only/` ones only where `devOnlyRealms` is on.
    private static List<Path> realmFiles(boolean devOnlyRealms) throws IOException {
        return realmFilePaths().stream().filter(name -> devOnlyRealms || !name.startsWith("dev-only/"))
                .map(REALM_FILES::resolve).toList();
    }

    private static void literalSecrets(JsonNode node, String file, List<String> violations) {
        literalSecrets(node, "", file, violations);
    }

    private static void literalSecrets(JsonNode node, String parentKey, String file, List<String> violations) {
        node.properties().forEach(entry -> {
            var key = entry.getKey();
            var value = entry.getValue();
            var secretKey = SECRET_KEYS.contains(key) || ("smtpServer".equals(parentKey) && "user".equals(key));
            if (secretKey && !value.asText().startsWith("$(env:")) {
                violations.add(file + " holds a literal " + key);
            }
            if (value.isObject()) {
                literalSecrets(value, key, file, violations);
            } else if (value.isArray()) {
                value.forEach(element -> {
                    if (element.isObject()) {
                        literalSecrets(element, key, file, violations);
                    }
                });
            }
        });
    }

    private static void writeWithoutExcludedSections(Path from, Path to) throws IOException {
        var realm = JSON.readTree(Files.readString(from));
        Files.writeString(to, RealmExports.withoutExcludedSections(realm).toString());
    }

    private static Map<String, String> fixedSecrets() {
        var secrets = new HashMap<String, String>();
        SECRET_VARIABLES.forEach(name -> secrets.put(name, "test-" + name.toLowerCase(Locale.ROOT)));
        return Map.copyOf(secrets);
    }

    // --- Keycloak -----------------------------------------------------------------------------------------------

    /// A Keycloak container, reachable by kcc as `keycloak` on the network when there is one. Realm files given are
    /// copied where `--import-realm` reads them.
    private static GenericContainer<?> newKeycloak(@Nullable Network onNetwork, List<Path> importFiles)
            throws IOException {
        var container = new GenericContainer<>(KeycloakAdmin.keycloakImage()).withExposedPorts(8080)
                .withEnv("KC_BOOTSTRAP_ADMIN_USERNAME", "admin").withEnv("KC_BOOTSTRAP_ADMIN_PASSWORD", "admin")
                .withCommand("start-dev")
                .waitingFor(Wait.forHttp("/realms/master").forPort(8080).withStartupTimeout(Duration.ofMinutes(3)));
        if (onNetwork != null) {
            container.withNetwork(onNetwork).withNetworkAliases("keycloak");
        }
        for (var provider : providerJars()) {
            container.withCopyFileToContainer(MountableFile.forHostPath(provider),
                    "/opt/keycloak/providers/" + provider.getFileName());
        }
        for (var file : importFiles) {
            container.withCopyFileToContainer(MountableFile.forHostPath(file),
                    "/opt/keycloak/data/import/" + file.getFileName());
        }
        return container;
    }

    /// The provider and theme jars the deployed Keycloak carries: the realm files name their authenticators, mapper and
    /// theme, and kcc, unlike `--import-realm`, refuses a flow whose authenticator the server does not have.
    private static List<Path> providerJars() throws IOException {
        try (Stream<Path> files = Files.list(ModuleFiles.at("src/dev-services/keycloak"))) {
            return files.filter(file -> file.getFileName().toString().endsWith(".jar")).sorted().toList();
        }
    }

    private static String urlOf(GenericContainer<?> container) {
        return "http://" + container.getHost() + ":" + container.getMappedPort(8080);
    }

    private static int realmStatus(String url, String realm) throws IOException, InterruptedException {
        var request = HttpRequest.newBuilder(URI.create(url + "/admin/realms/" + realm))
                .header("Authorization", "Bearer " + KeycloakAdmin.adminToken(url)).GET().build();
        try (var client = HttpClient.newHttpClient()) {
            return client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
        }
    }

    private static JsonNode realm(String realm) throws IOException, InterruptedException {
        return KeycloakAdmin.admin(keycloakUrl, "GET", "/admin/realms/" + realm);
    }

    private static void setRegistrationEmailAsUsername(String realm, boolean value)
            throws IOException, InterruptedException {
        var representation = (ObjectNode) realm(realm);
        representation.put("registrationEmailAsUsername", value);
        KeycloakAdmin.admin(keycloakUrl, "PUT", "/admin/realms/" + realm, representation.toString());
    }

    private static JsonNode client(String realm, String clientId) throws IOException, InterruptedException {
        var clients = KeycloakAdmin.admin(keycloakUrl, "GET",
                "/admin/realms/" + realm + "/clients?clientId=" + URLEncoder.encode(clientId, StandardCharsets.UTF_8));
        assertThat(clients).as("client %s/%s", realm, clientId).hasSize(1);
        return clients.get(0);
    }

    private static List<String> audienceMapperIds(String realm, String clientId)
            throws IOException, InterruptedException {
        var ids = new ArrayList<String>();
        var mappers = KeycloakAdmin.admin(keycloakUrl, "GET",
                "/admin/realms/" + realm + "/clients/" + client(realm, clientId).get("id").asText()
                        + "/protocol-mappers/models");
        for (var mapper : mappers) {
            if ("oidc-audience-mapper".equals(mapper.path("protocolMapper").asText())
                    && AUDIENCE.equals(mapper.path("config").path("included.client.audience").asText())) {
                ids.add(mapper.get("id").asText());
            }
        }
        return ids;
    }

    private static void removeAudienceMapper(String realm, String clientId) throws IOException, InterruptedException {
        var ids = audienceMapperIds(realm, clientId);
        assertThat(ids).as("precondition: %s/%s has the audience mapper", realm, clientId).hasSize(1);
        KeycloakAdmin.admin(keycloakUrl, "DELETE", "/admin/realms/" + realm + "/clients/"
                + client(realm, clientId).get("id").asText() + "/protocol-mappers/models/" + ids.getFirst());
    }

    private static List<String> defaultScopes(String realm, String clientId) throws IOException, InterruptedException {
        var names = new ArrayList<String>();
        KeycloakAdmin.admin(keycloakUrl, "GET", "/admin/realms/" + realm + "/clients/"
                + client(realm, clientId).get("id").asText() + "/default-client-scopes")
                .forEach(scope -> names.add(scope.path("name").asText()));
        return names;
    }

    /// The client roles a user holds directly in a realm, per client, read from the Keycloak at `url`; empty where the
    /// user holds none or does not exist.
    private static Map<String, Set<String>> clientGrants(String url, String realm, String username)
            throws IOException, InterruptedException {
        var users = KeycloakAdmin.admin(url, "GET", "/admin/realms/" + realm + "/users?exact=true&username="
                + URLEncoder.encode(username, StandardCharsets.UTF_8));
        var grants = new HashMap<String, Set<String>>();
        if (users.isEmpty()) {
            return grants;
        }
        var mappings = KeycloakAdmin.admin(url, "GET",
                "/admin/realms/" + realm + "/users/" + users.get(0).get("id").asText() + "/role-mappings")
                .path("clientMappings");
        mappings.properties().forEach(entry -> {
            var roles = new TreeSet<String>();
            entry.getValue().path("mappings").forEach(role -> roles.add(role.path("name").asText()));
            grants.put(entry.getKey(), roles);
        });
        return grants;
    }

    /// The users of a realm file as the client roles each is given, per username.
    private static Map<String, Map<String, Set<String>>> fileGrants(JsonNode realm) {
        var grants = new HashMap<String, Map<String, Set<String>>>();
        for (var user : realm.path("users")) {
            var roles = new HashMap<String, Set<String>>();
            user.path("clientRoles").properties().forEach(entry -> {
                var names = new TreeSet<String>();
                entry.getValue().forEach(name -> names.add(name.asText()));
                roles.put(entry.getKey(), names);
            });
            grants.put(user.path("username").asText(), roles);
        }
        return grants;
    }

    /// The status of an Admin API read called as the service account, unasserted: a refusal is a result here.
    private static int adminApiStatus(AdminApiProbe probe) throws IOException, InterruptedException {
        var token = AccessTokens.clientCredentials(keycloakUrl, probe.realm(), ADMIN_API_ACCOUNT,
                variables.get(probe.secretVariable()));
        var request = HttpRequest
                .newBuilder(URI.create(keycloakUrl + "/admin/realms/" + probe.realm() + "/" + probe.path()))
                .header("Authorization", "Bearer " + token).GET().build();
        try (var client = HttpClient.newHttpClient()) {
            return client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
        }
    }

    /// An Admin API read of a realm and the variable holding the account's secret.
    private record AdminApiProbe(String realm, String secretVariable, String path) {
    }

    // --- what ASR creates at runtime ----------------------------------------------------------------------------

    /// What ASR writes into Keycloak at runtime: a system client, a participant user, an organization with that user as
    /// member, and an administrator in the admin realm.
    private record AsrObjects(
            String clientId,
            String username,
            String organizationName,
            String adminUsername,
            String adminUserId) {

        static AsrObjects create() throws IOException, InterruptedException {
            var suffix = UUID.randomUUID().toString();
            var clientId = "system-" + suffix;
            var username = "asr-user-" + suffix + "@asr.example";
            var organizationName = "asr-org-" + suffix;
            var adminUsername = "asr-admin-" + suffix + "@asr.example";

            var participant = "/admin/realms/asr-participant";
            KeycloakAdmin.admin(keycloakUrl, "POST", participant + "/clients",
                    JSON.createObjectNode().put("clientId", clientId).put("enabled", true).put("publicClient", false)
                            .put("serviceAccountsEnabled", true).toString());
            KeycloakAdmin.admin(keycloakUrl, "POST", participant + "/users", JSON.createObjectNode()
                    .put("username", username).put("email", username).put("enabled", true).toString());
            var userId = userId("asr-participant", username);
            var organization = JSON.createObjectNode().put("name", organizationName).put("alias", organizationName);
            organization.putArray("domains").addObject().put("name", suffix + ".asr.example");
            KeycloakAdmin.admin(keycloakUrl, "POST", participant + "/organizations", organization.toString());
            KeycloakAdmin.admin(keycloakUrl, "POST",
                    participant + "/organizations/" + organizationId(organizationName) + "/members",
                    JSON.valueToTree(userId).toString());
            KeycloakAdmin.admin(keycloakUrl, "POST", "/admin/realms/asr-admin/users", JSON.createObjectNode()
                    .put("username", adminUsername).put("email", adminUsername).put("enabled", true).toString());
            var adminUserId = userId("asr-admin", adminUsername);
            grantSystemServiceAccountRole(clientId);
            var created = new AsrObjects(clientId, username, organizationName, adminUsername, adminUserId);
            assertThat(created.present()).as("precondition: the objects exist before the second run")
                    .containsExactlyInAnyOrderElementsOf(created.all());
            return created;
        }

        /// Gives the service account Keycloak created for the system client a client role no file lists, so that a kcc
        /// run that stripped grants of service accounts the file does not name would show.
        private static void grantSystemServiceAccountRole(String clientId) throws IOException, InterruptedException {
            var base = "/admin/realms/asr-participant";
            var accountId = userId("asr-participant", SERVICE_ACCOUNT_PREFIX + clientId);
            var realmManagementId = client("asr-participant", REALM_MANAGEMENT).get("id").asText();
            var role = KeycloakAdmin.admin(keycloakUrl, "GET",
                    base + "/clients/" + realmManagementId + "/roles/" + SYSTEM_ACCOUNT_ROLE);
            KeycloakAdmin.admin(keycloakUrl, "POST",
                    base + "/users/" + accountId + "/role-mappings/clients/" + realmManagementId,
                    JSON.createArrayNode().add(role).toString());
        }

        Set<String> all() {
            return Set.of("client:" + clientId, "user:" + username, "organization:" + organizationName,
                    "member:" + username, "admin-user:" + adminUsername,
                    "service-account:" + serviceAccountName());
        }

        private String serviceAccountName() {
            return SERVICE_ACCOUNT_PREFIX + clientId;
        }

        Set<String> present() throws IOException, InterruptedException {
            var present = new HashSet<String>();
            var participant = "/admin/realms/asr-participant";
            var clients = KeycloakAdmin.admin(keycloakUrl, "GET",
                    participant + "/clients?clientId=" + URLEncoder.encode(clientId, StandardCharsets.UTF_8));
            if (!clients.isEmpty()) {
                present.add("client:" + clientId);
            }
            if (!KeycloakAdmin.admin(keycloakUrl, "GET", participant + "/users?exact=true&username="
                    + URLEncoder.encode(username, StandardCharsets.UTF_8)).isEmpty()) {
                present.add("user:" + username);
            }
            var organizations = KeycloakAdmin.admin(keycloakUrl, "GET", participant
                    + "/organizations?exact=true&search="
                    + URLEncoder.encode(organizationName, StandardCharsets.UTF_8));
            if (!organizations.isEmpty()) {
                present.add("organization:" + organizationName);
                var members = KeycloakAdmin.admin(keycloakUrl, "GET",
                        participant + "/organizations/" + organizations.get(0).get("id").asText() + "/members");
                for (var member : members) {
                    if (username.equals(member.path("username").asText())) {
                        present.add("member:" + username);
                    }
                }
            }
            if (!KeycloakAdmin.admin(keycloakUrl, "GET", participant + "/users?exact=true&username="
                    + URLEncoder.encode(serviceAccountName(), StandardCharsets.UTF_8)).isEmpty()) {
                present.add("service-account:" + serviceAccountName());
            }
            if (!KeycloakAdmin.admin(keycloakUrl, "GET", "/admin/realms/asr-admin/users?exact=true&username="
                    + URLEncoder.encode(adminUsername, StandardCharsets.UTF_8)).isEmpty()) {
                present.add("admin-user:" + adminUsername);
            }
            return present;
        }

        private static String userId(String realm, String username) throws IOException, InterruptedException {
            return KeycloakAdmin.admin(keycloakUrl, "GET", "/admin/realms/" + realm + "/users?exact=true&username="
                    + URLEncoder.encode(username, StandardCharsets.UTF_8)).get(0).get("id").asText();
        }

        private static String organizationId(String name) throws IOException, InterruptedException {
            return KeycloakAdmin
                    .admin(keycloakUrl, "GET", "/admin/realms/asr-participant/organizations?exact=true&search="
                            + URLEncoder.encode(name, StandardCharsets.UTF_8))
                    .get(0).get("id").asText();
        }
    }
}
