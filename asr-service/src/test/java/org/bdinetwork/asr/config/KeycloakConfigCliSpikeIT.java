package org.bdinetwork.asr.config;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.stream.Collectors;

import org.bdinetwork.asr.testsupport.KeycloakAdmin;
import org.bdinetwork.asr.testsupport.KeycloakConfigCli;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.startupcheck.OneShotStartupCheckStrategy;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import static org.assertj.core.api.Assertions.assertThat;

/// Spike for TDR-INLANDBASE-0090: can keycloak-config-cli (kcc) own Keycloak realm structure? One test per question the
/// TDR asks. Every claim is about what a real Keycloak does under a real kcc container, so nothing here is stubbed.
///
/// @implNote Keycloak runs as a container of its own, from the image `application.properties` pins for dev. kcc runs as
///           a one-shot container from the upstream image, configured only through its environment. Each test uses a
///           realm of its own, so the tests share one Keycloak and need no cleanup. The fixtures under `kcc-spike/`
///           carry the placeholder `__REALM__`. Outside Quarkus the admin API is called over plain HTTP.
///
/// @apiNote Opt-in: the `keycloak-config-cli-spike` tag keeps it out of a plain `verify`, because it pulls the kcc image
///          and needs the network. Run it, and only it, from `asr-service/` with `./mvnw
///          -Pkeycloak-config-cli-spike verify`.
@Tag("requires-database")
@Tag("keycloak-config-cli-spike")
class KeycloakConfigCliSpikeIT {

    private static final String KCC_IMAGE = KeycloakConfigCli.digestReference();
    /// kcc's own exit code, printed after it: a container that exits non-zero fails Testcontainers' one-shot start and
    /// is removed with its logs, so the wrapper keeps the container's own exit at zero.
    private static final String EXIT_MARKER = "KCC_EXIT=";
    private static final String KCC_ATTRIBUTE_PREFIX = "de.adorsys.keycloak.config.";
    private static final String FIXED_ORG_ID = "7c0ffee0-0000-4000-8000-000000000001";
    private static final ObjectMapper JSON = new ObjectMapper();

    @SuppressWarnings("NullAway.Init") // set in @BeforeAll
    private static Network network;
    @SuppressWarnings("NullAway.Init") // set in @BeforeAll
    private static GenericContainer<?> keycloak;
    @SuppressWarnings("NullAway.Init") // set in @BeforeAll
    private static String keycloakUrl;
    /// The master realm's access token lives 60 seconds; it is reused for 30.
    private static @Nullable String adminToken;
    private static Instant adminTokenExpiry = Instant.EPOCH;

    @TempDir
    @SuppressWarnings("NullAway.Init") // injected by JUnit
    Path workDirectory;

    private enum RemoteState {
        ON, OFF
    }

    private enum Cache {
        ON, OFF
    }

    /// kcc's `IMPORT_MANAGED_ORGANIZATION`: whether a file's `organizations` list deletes the organizations it lacks.
    private enum ManagedOrganization {
        FULL, NO_DELETE
    }

    /// The outcome of one kcc container: its exit code and everything it logged.
    private record KccRun(long exitCode, String logs) {
    }

    @BeforeAll
    static void startKeycloak() throws IOException {
        network = Network.newNetwork();
        keycloak = new GenericContainer<>(KeycloakAdmin.keycloakImage()).withNetwork(network)
                .withNetworkAliases("keycloak")
                .withExposedPorts(8080).withEnv("KC_BOOTSTRAP_ADMIN_USERNAME", "admin")
                .withEnv("KC_BOOTSTRAP_ADMIN_PASSWORD", "admin").withCommand("start-dev")
                .waitingFor(Wait.forHttp("/realms/master").forPort(8080).withStartupTimeout(Duration.ofMinutes(3)));
        keycloak.start();
        keycloakUrl = "http://" + keycloak.getHost() + ":" + keycloak.getMappedPort(8080);
    }

    @AfterAll
    static void stopKeycloak() {
        keycloak.stop();
        network.close();
    }

    /// An `organizations` section creates its organizations, each with an id Keycloak assigns: the id in the file is
    /// not kept.
    @Test
    void a1_anOrganizationSection_createsTheOrganization_withAnIdKeycloakAssigns() throws Exception {
        var realm = "spike-a1";

        var run = kcc(realm, "spike-realm.yaml", RemoteState.ON, Cache.OFF);

        assertThat(run.exitCode()).as(run.logs()).isZero();
        var organizations = admin("GET", "/admin/realms/" + realm + "/organizations", null);
        System.out.println("SPIKE a1 organizations after import of fixed id " + FIXED_ORG_ID + ": " + organizations);
        assertThat(organizations).as("organizations of the realm").singleElement()
                .satisfies(organization -> assertThat(organization.path("alias").asText()).isEqualTo("spike-fixed-org"))
                .satisfies(organization -> assertThat(organization.path("id").asText()).isNotEqualTo(FIXED_ORG_ID));
    }

    /// Keycloak, not kcc, drops the id: its organization endpoint assigns a new one, and only a realm created with the
    /// organization in it keeps the id the representation names.
    @Test
    void a2_theOrganizationEndpointAssignsItsOwnId_whileARealmCreatedWithTheOrganizationKeepsIt() throws Exception {
        var realm = "spike-a2";
        admin("POST", "/admin/realms", JSON.createObjectNode().put("realm", realm).put("enabled", true)
                .put("organizationsEnabled", true).toString());
        admin("POST", "/admin/realms/" + realm + "/organizations", organization(FIXED_ORG_ID, "spike-posted-org"));
        var withOrganization = JSON.createObjectNode().put("realm", realm + "-created").put("enabled", true)
                .put("organizationsEnabled", true);
        withOrganization.putArray("organizations").add(JSON.readTree(organization(FIXED_ORG_ID, "spike-created-org")));
        admin("POST", "/admin/realms", withOrganization.toString());

        assertThat(admin("GET", "/admin/realms/" + realm + "/organizations", null)).singleElement()
                .satisfies(organization -> assertThat(organization.path("id").asText()).as("posted organization id")
                        .isNotEqualTo(FIXED_ORG_ID));
        assertThat(admin("GET", "/admin/realms/" + realm + "-created/organizations", null)).singleElement()
                .satisfies(organization -> assertThat(organization.path("id").asText())
                        .as("id of an organization in a created realm").isEqualTo(FIXED_ORG_ID));
    }

    /// An organization Keycloak refuses ends the organization import with a warning, and kcc still exits 0: the exit
    /// code does not prove the organizations exist.
    @Test
    void a3_aRefusedOrganization_stopsTheOrganizationImport_andKccStillExitsZero() throws Exception {
        var realm = "spike-a3";

        var run = kcc(realm, "spike-realm-conflicting-organizations.yaml", RemoteState.ON, Cache.OFF);

        System.out.println("SPIKE a3 organization import log:\n" + linesContaining(run.logs(), "organization"));
        assertThat(run.exitCode()).as(run.logs()).isZero();
        assertThat(run.logs()).contains("Failed to import organizations for realm '" + realm + "'");
        var aliases = new HashSet<String>();
        admin("GET", "/admin/realms/" + realm + "/organizations", null)
                .forEach(organization -> aliases.add(organization.path("alias").asText()));
        assertThat(aliases).as("organizations of the realm").containsExactly("spike-first-org");
    }

    @Test
    void b1_remoteStateOn_sparesTheOrganizationMemberUserAndClientAsrCreated() throws Exception {
        var realm = "spike-b1";
        assertThat(kcc(realm, "spike-realm.yaml", RemoteState.ON, Cache.OFF).exitCode()).isZero();
        var asr = createAsrObjects(realm);

        var run = kcc(realm, "spike-realm-without-kcc-client.yaml", RemoteState.ON, Cache.OFF);

        assertThat(run.exitCode()).as(run.logs()).isZero();
        assertThat(asr.present(realm)).as("ASR objects after a run with remote state on").isEqualTo(asr.all());
    }

    @Test
    void b2_aClientKccCreated_isDeletedWhenRemovedFromTheFile_andTheGuardFailsWithRemoteStateOff() throws Exception {
        var realm = "spike-b2";
        assertThat(kcc(realm, "spike-realm.yaml", RemoteState.ON, Cache.OFF).exitCode()).isZero();
        assertThat(clientIds(realm)).contains("spike-kcc-client");

        assertThat(kcc(realm, "spike-realm-without-kcc-client.yaml", RemoteState.ON, Cache.OFF).exitCode()).isZero();
        assertThat(clientIds(realm)).as("remote state deletes what kcc created").doesNotContain("spike-kcc-client");

        var offRealm = "spike-b2-off";
        assertThat(kcc(offRealm, "spike-realm.yaml", RemoteState.OFF, Cache.OFF).exitCode()).isZero();
        var asr = createAsrObjects(offRealm);
        var run = kcc(offRealm, "spike-realm-without-kcc-client.yaml", RemoteState.OFF, Cache.OFF);
        assertThat(run.exitCode()).as(run.logs()).isZero();
        var survivors = asr.present(offRealm);
        System.out.println("SPIKE b2 remote state OFF: ASR objects " + asr.all() + " -> survivors " + survivors);
        assertThat(survivors).as("with remote state off the guard is gone: the ASR client is deleted")
                .doesNotContain("client:" + asr.clientId());
        assertThat(survivors).as("with remote state off the organization, its member and the user survive")
                .containsExactlyInAnyOrder("organization:" + asr.organizationName(), "member:" + asr.username(),
                        "user:" + asr.username());
    }

    /// Remote state does not cover organizations: a file with an `organizations` list deletes every organization the
    /// list lacks, ASR's included, unless kcc runs with `IMPORT_MANAGED_ORGANIZATION=NO_DELETE`. ASR's user and client
    /// survive either way.
    @Test
    void b3_anOrganizationsList_deletesTheOrganizationAsrCreated_unlessManagedOrganizationIsNoDelete()
            throws Exception {
        var full = "spike-b3-full";
        assertThat(kcc(full, "spike-realm.yaml", RemoteState.ON, Cache.OFF).exitCode()).isZero();
        var asrFull = createAsrObjects(full);
        var fullRun = kcc(full, "spike-realm.yaml", RemoteState.ON, Cache.OFF);
        assertThat(fullRun.exitCode()).as(fullRun.logs()).isZero();
        var fullSurvivors = asrFull.present(full);

        var noDelete = "spike-b3-no-delete";
        assertThat(kcc(noDelete, "spike-realm.yaml", RemoteState.ON, Cache.OFF, ManagedOrganization.NO_DELETE)
                .exitCode()).isZero();
        var asrNoDelete = createAsrObjects(noDelete);
        var noDeleteRun = kcc(noDelete, "spike-realm.yaml", RemoteState.ON, Cache.OFF, ManagedOrganization.NO_DELETE);
        assertThat(noDeleteRun.exitCode()).as(noDeleteRun.logs()).isZero();

        System.out.println("SPIKE b3 FULL: ASR objects " + asrFull.all() + " -> survivors " + fullSurvivors);
        assertThat(fullSurvivors).as("FULL with remote state on: the organization and its member are deleted")
                .containsExactlyInAnyOrder("user:" + asrFull.username(), "client:" + asrFull.clientId());
        assertThat(asrNoDelete.present(noDelete)).as("NO_DELETE: every ASR object survives")
                .isEqualTo(asrNoDelete.all());
    }

    /// kcc resets a value it holds in a client attribute, a protocol-mapper config or an identity-provider config. A
    /// key the file does not name survives a run in client attributes and identity-provider config, which kcc merges,
    /// and is removed from a protocol-mapper config, which kcc replaces.
    @Test
    void e_aKeyAddedOutsideTheFile_survivesInClientAttributesAndIdpConfig_andIsRemovedFromAMapperConfig()
            throws Exception {
        var realm = "spike-e";
        assertThat(kcc(realm, "spike-realm-config-maps.yaml", RemoteState.ON, Cache.OFF).exitCode()).isZero();
        var clientPath = "/admin/realms/" + realm + "/clients/" + clientUuid(realm, "spike-maps-client");
        var mappersPath = clientPath + "/protocol-mappers/models";
        var idpPath = "/admin/realms/" + realm + "/identity-provider/instances/spike-idp";
        var client = (ObjectNode) admin("GET", clientPath, null);
        ((ObjectNode) client.get("attributes")).put("pkce.code.challenge.method", "plain").put("spikeForeign", "added");
        admin("PUT", clientPath, client.toString());
        var mapper = (ObjectNode) admin("GET", mappersPath, null).get(0);
        ((ObjectNode) mapper.get("config")).put("claim.value", "drifted").put("spikeForeign", "added");
        admin("PUT", mappersPath + "/" + mapper.get("id").asText(), mapper.toString());
        var idp = (ObjectNode) admin("GET", idpPath, null);
        ((ObjectNode) idp.get("config")).put("defaultScope", "openid drifted").put("spikeForeign", "added");
        admin("PUT", idpPath, idp.toString());
        assertThat(List.of(admin("GET", clientPath, null).path("attributes"),
                admin("GET", mappersPath, null).get(0).path("config"), admin("GET", idpPath, null).path("config")))
                .as("the drift Keycloak stored before the second run")
                .allSatisfy(map -> assertThat(map.path("spikeForeign").asText()).isEqualTo("added"));

        var run = kcc(realm, "spike-realm-config-maps.yaml", RemoteState.ON, Cache.OFF);

        assertThat(run.exitCode()).as(run.logs()).isZero();
        var attributes = admin("GET", clientPath, null).path("attributes");
        var mapperConfig = admin("GET", mappersPath, null).get(0).path("config");
        var idpConfig = admin("GET", idpPath, null).path("config");
        System.out.println("SPIKE e after the second run: client attributes " + attributes + ", mapper config "
                + mapperConfig + ", identity-provider config " + idpConfig);
        assertThat(attributes.path("pkce.code.challenge.method").asText()).as("client attribute value")
                .isEqualTo("S256");
        assertThat(mapperConfig.path("claim.value").asText()).as("mapper config value").isEqualTo("from-file");
        assertThat(idpConfig.path("defaultScope").asText()).as("identity-provider config value").isEqualTo("openid");
        assertThat(attributes.path("spikeForeign").asText()).as("added client attribute").isEqualTo("added");
        assertThat(idpConfig.path("spikeForeign").asText()).as("added identity-provider config key").isEqualTo("added");
        assertThat(mapperConfig.has("spikeForeign")).as("added mapper config key").isFalse();
    }

    @Test
    void c_cacheOffRevertsDrift_cacheOnLetsItStand() throws Exception {
        var realm = "spike-c";
        assertThat(kcc(realm, "spike-realm.yaml", RemoteState.ON, Cache.ON).exitCode()).isZero();
        assertThat(marker(realm)).isEqualTo("from-file");

        setMarker(realm, "drifted");
        assertThat(kcc(realm, "spike-realm.yaml", RemoteState.ON, Cache.ON).exitCode()).isZero();
        assertThat(marker(realm)).as("cache on: unchanged file is skipped, drift survives").isEqualTo("drifted");

        assertThat(kcc(realm, "spike-realm.yaml", RemoteState.ON, Cache.OFF).exitCode()).isZero();
        assertThat(marker(realm)).as("cache off: drift is reverted").isEqualTo("from-file");
    }

    @Test
    void d_twoConcurrentRuns_endInTheSameStateAsOne() throws Exception {
        var concurrent = "spike-d-two";
        var single = "spike-d-one";

        var first = CompletableFuture.supplyAsync(() -> kccUnchecked(concurrent, "spike-realm.yaml"));
        var second = CompletableFuture.supplyAsync(() -> kccUnchecked(concurrent, "spike-realm.yaml"));
        var runs = List.of(first.get(), second.get());
        var one = kcc(single, "spike-realm.yaml", RemoteState.ON, Cache.OFF);

        for (var run : runs) {
            System.out.println("SPIKE d concurrent run: exit " + run.exitCode() + "\n" + tail(run.logs()));
        }
        assertThat(one.exitCode()).as(one.logs()).isZero();
        assertThat(runs).as("at least one concurrent run succeeds").anyMatch(run -> run.exitCode() == 0);
        assertThat(normalizedExport(concurrent)).isEqualTo(normalizedExport(single));
    }

    // --- kcc ---------------------------------------------------------------------------------------------------

    private KccRun kccUnchecked(String realm, String fixture) {
        try {
            return kcc(realm, fixture, RemoteState.ON, Cache.OFF);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private KccRun kcc(String realm, String fixture, RemoteState remoteState, Cache cache) throws IOException {
        return kcc(realm, fixture, remoteState, cache, ManagedOrganization.FULL);
    }

    /// Runs kcc once over the fixture, with `__REALM__` replaced by `realm`.
    private KccRun kcc(
            String realm,
            String fixture,
            RemoteState remoteState,
            Cache cache,
            ManagedOrganization managedOrganization) throws IOException {
        var directory = Files.createTempDirectory(workDirectory, "kcc");
        var content = Files.readString(ModuleFiles.at("src/test/resources/kcc-spike/" + fixture))
                .replace("__REALM__", realm);
        var file = directory.resolve("realm.yaml");
        Files.writeString(file, content);
        try (var container = new GenericContainer<>(KCC_IMAGE).withNetwork(network)
                .withCreateContainerCmdModifier(command -> command.withEntrypoint("/bin/sh", "-c",
                        "java $JAVA_OPTS -jar /app/keycloak-config-cli.jar; echo " + EXIT_MARKER + "$?"))
                .withEnv("KEYCLOAK_URL", "http://keycloak:8080").withEnv("KEYCLOAK_USER", "admin")
                .withEnv("KEYCLOAK_PASSWORD", "admin").withEnv("IMPORT_FILES_LOCATIONS", "/config/*.yaml")
                .withEnv("IMPORT_REMOTESTATE_ENABLED", String.valueOf(remoteState == RemoteState.ON))
                .withEnv("IMPORT_CACHE_ENABLED", String.valueOf(cache == Cache.ON))
                .withEnv("IMPORT_MANAGED_ORGANIZATION", managedOrganization.name())
                .withCopyFileToContainer(MountableFile.forHostPath(file, 0644), "/config/realm.yaml")
                .withStartupCheckStrategy(new OneShotStartupCheckStrategy().withTimeout(Duration.ofMinutes(3)))) {
            container.start();
            var logs = container.getLogs();
            var exitMarkerAt = logs.lastIndexOf(EXIT_MARKER);
            if (exitMarkerAt < 0) {
                throw new IllegalStateException("kcc printed no exit marker: " + logs);
            }
            return new KccRun(Long.parseLong(logs.substring(exitMarkerAt + EXIT_MARKER.length()).strip()), logs);
        }
    }

    private static String linesContaining(String logs, String text) {
        return logs.lines().filter(line -> line.toLowerCase(Locale.ROOT).contains(text))
                .collect(Collectors.joining("\n"));
    }

    private static String tail(String logs) {
        var lines = logs.strip().split("\n");
        return String.join("\n", List.of(lines).subList(Math.max(0, lines.length - 8), lines.length));
    }

    // --- ASR-created objects ----------------------------------------------------------------------------------

    /// What ASR creates at runtime: an organization with a member, a user and a system client.
    private record AsrObjects(String organizationName, String username, String clientId) {

        Set<String> all() {
            return Set.of("organization:" + organizationName, "member:" + username, "user:" + username,
                    "client:" + clientId);
        }

        Set<String> present(String realm) throws IOException, InterruptedException {
            var present = new HashSet<String>();
            var organizations = admin("GET", "/admin/realms/" + realm + "/organizations?exact=true&search="
                    + URLEncoder.encode(organizationName, StandardCharsets.UTF_8), null);
            if (!organizations.isEmpty()) {
                present.add("organization:" + organizationName);
                var members = admin("GET", "/admin/realms/" + realm + "/organizations/"
                        + organizations.get(0).get("id").asText() + "/members", null);
                for (var member : members) {
                    if (username.equals(member.path("username").asText())) {
                        present.add("member:" + username);
                    }
                }
            }
            if (!admin("GET", "/admin/realms/" + realm + "/users?exact=true&username=" + username, null).isEmpty()) {
                present.add("user:" + username);
            }
            if (clientIds(realm).contains(clientId)) {
                present.add("client:" + clientId);
            }
            return present;
        }
    }

    private static AsrObjects createAsrObjects(String realm) throws IOException, InterruptedException {
        var asr = new AsrObjects("asr-org-" + realm, "asr-user-" + realm, "system-spike-" + realm);
        var user = JSON.createObjectNode().put("username", asr.username()).put("email", asr.username() + "@asr.example")
                .put("enabled", true);
        admin("POST", "/admin/realms/" + realm + "/users", user.toString());
        var userId = admin("GET", "/admin/realms/" + realm + "/users?exact=true&username=" + asr.username(), null)
                .get(0).get("id").asText();
        var organization = JSON.createObjectNode().put("name", asr.organizationName()).put("alias",
                asr.organizationName());
        organization.putArray("domains").addObject().put("name", realm + "-asr.example");
        admin("POST", "/admin/realms/" + realm + "/organizations", organization.toString());
        var organizationId = admin("GET", "/admin/realms/" + realm + "/organizations?exact=true&search="
                + URLEncoder.encode(asr.organizationName(), StandardCharsets.UTF_8), null).get(0).get("id").asText();
        admin("POST", "/admin/realms/" + realm + "/organizations/" + organizationId + "/members",
                JSON.valueToTree(userId).toString());
        var client = JSON.createObjectNode().put("clientId", asr.clientId()).put("enabled", true)
                .put("publicClient", true);
        admin("POST", "/admin/realms/" + realm + "/clients", client.toString());
        assertThat(asr.present(realm)).isEqualTo(asr.all());
        return asr;
    }

    // --- realm state ------------------------------------------------------------------------------------------

    private static Set<String> clientIds(String realm) throws IOException, InterruptedException {
        var ids = new HashSet<String>();
        for (var client : admin("GET", "/admin/realms/" + realm + "/clients", null)) {
            ids.add(client.get("clientId").asText());
        }
        return ids;
    }

    private static String clientUuid(String realm, String clientId) throws IOException, InterruptedException {
        return admin("GET", "/admin/realms/" + realm + "/clients?clientId=" + clientId, null).get(0).get("id").asText();
    }

    private static String organization(String id, String alias) {
        var organization = JSON.createObjectNode().put("id", id).put("name", alias).put("alias", alias)
                .put("enabled", true);
        organization.putArray("domains").addObject().put("name", alias + ".example");
        return organization.toString();
    }

    private static String marker(String realm) throws IOException, InterruptedException {
        return admin("GET", "/admin/realms/" + realm, null).path("attributes").path("spikeMarker").asText();
    }

    private static void setMarker(String realm, String value) throws IOException, InterruptedException {
        var representation = (ObjectNode) admin("GET", "/admin/realms/" + realm, null);
        ((ObjectNode) representation.get("attributes")).put("spikeMarker", value);
        admin("PUT", "/admin/realms/" + realm, representation.toString());
    }

    /// The realm's partial export with what differs between two runs of the same file removed: generated ids, masked
    /// secrets and the realm name.
    private static String normalizedExport(String realm) throws IOException, InterruptedException {
        var export = admin("POST",
                "/admin/realms/" + realm + "/partial-export?exportClients=true&exportGroupsAndRoles=true", "");
        normalize(export);
        return export.toString().replace(realm, "REALM");
    }

    /// Removes the volatile fields and puts every array in a stable order: Keycloak exports roles, scopes and the like
    /// in no fixed order.
    private static void normalize(JsonNode node) {
        if (node instanceof ObjectNode object) {
            for (var volatileField : List.of("id", "containerId", "secret")) {
                object.remove(volatileField);
            }
            // kcc's own bookkeeping attributes: the import checksum hashes the file, whose realm name differs here
            object.properties().removeIf(property -> property.getKey().startsWith(KCC_ATTRIBUTE_PREFIX));
            object.elements().forEachRemaining(KeycloakConfigCliSpikeIT::normalize);
        } else if (node instanceof ArrayNode array) {
            array.elements().forEachRemaining(KeycloakConfigCliSpikeIT::normalize);
            var sorted = new ArrayList<JsonNode>();
            array.elements().forEachRemaining(sorted::add);
            sorted.sort(Comparator.comparing(JsonNode::toString));
            array.removeAll();
            array.addAll(sorted);
        }
    }

    // --- plain-HTTP admin API ---------------------------------------------------------------------------------

    private static String cachedAdminToken() throws IOException, InterruptedException {
        if (adminToken != null && Instant.now().isBefore(adminTokenExpiry)) {
            return adminToken;
        }
        adminToken = KeycloakAdmin.adminToken(keycloakUrl);
        adminTokenExpiry = Instant.now().plusSeconds(30);
        return adminToken;
    }

    private static JsonNode admin(String method, String path, @Nullable String json)
            throws IOException, InterruptedException {
        return KeycloakAdmin.adminWithToken(keycloakUrl, cachedAdminToken(), method, path, json);
    }
}
