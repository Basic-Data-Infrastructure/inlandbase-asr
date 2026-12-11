package org.bdinetwork.asr.config;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.bdinetwork.asr.testsupport.AccRealms;
import org.bdinetwork.asr.testsupport.DeploymentTree;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

import static org.assertj.core.api.Assertions.assertThat;

/// The Admin Realm imports (ADR-00033): what makes the realm an admin-only realm, and the dev and preview copies kept
/// in step apart from the documented environment divergences — the same contract `DevPreviewRealmSyncTest` holds the
/// Participant Realm to.
class AdminRealmFilesTest {

    private static final Path DEV = ModuleFiles.at("src/dev-services/keycloak/asr-admin-realm.json");
    private static final Path PREVIEW = ModuleFiles
            .at("../infrastructure/azure-cluster/keycloak/realms/asr-admin-realm.json");
    private static final Path PARTICIPANT_DEV = ModuleFiles.at("src/dev-services/keycloak/asr-participant-realm.json");
    private static final Path PARTICIPANT_PREVIEW = ModuleFiles
            .at("../infrastructure/azure-cluster/keycloak/realms/asr-participant-realm.json");

    private static final String PORTAL_CLIENT = "asr-admin-portal";
    private static final String SERVICE_ADMIN_CLIENT = "asr-service-admin";
    private static final String PREVIEW_ORIGIN = "https://asr-admin.preview.inlandbase.com/*";

    private static final ObjectMapper MAPPER = new ObjectMapper();

    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @Test
    void bothCopies_nameTheRealmTheAdminTenantPointsAt() {
        for (var realm : List.of(read(DEV), read(PREVIEW))) {
            assertThat(realm.get("realm").asText()).isEqualTo("asr-admin");
        }
    }

    @Test
    void theRealm_holdsAdministratorsOnly() {
        var realm = read(DEV);

        assertThat(names(realm.path("roles").path("realm"), "name"))
                .as("the only role this realm defines; participant roles belong to the Participant Realm")
                .containsExactly(Roles.ASSOCIATION_ADMIN);
        assertThat(realm.path("organizationsEnabled").asBoolean()).as("organizations are participants").isFalse();
        assertThat(realm.path("identityProviders")).as("no eHerkenning broker: that is a participant journey")
                .isEmpty();
        assertThat(realm.path("registrationAllowed").asBoolean()).isFalse();
        for (var user : realm.get("users")) {
            if (!user.has("serviceAccountClientId")) {
                assertThat(texts(user.get("realmRoles")))
                        .as("person '%s'", user.get("username").asText())
                        .containsExactly(Roles.ASSOCIATION_ADMIN);
            }
        }
    }

    @Test
    void theAdminPortalClient_isAConfidentialCodeFlowClientOnPort8082() {
        var client = client(read(DEV), PORTAL_CLIENT);

        assertThat(client.get("publicClient").asBoolean()).isFalse();
        assertThat(client.get("standardFlowEnabled").asBoolean()).isTrue();
        assertThat(client.get("directAccessGrantsEnabled").asBoolean()).as("no password grant").isFalse();
        assertThat(client.path("attributes").path("pkce.code.challenge.method").asText()).isEqualTo("S256");
        assertThat(texts(client.get("redirectUris"))).contains("http://localhost:8082/*");
    }

    @Test
    void theServiceAccount_managesUsersAndNothingElse() {
        var realm = read(DEV);
        var account = users(realm).stream()
                .filter(user -> SERVICE_ADMIN_CLIENT.equals(user.path("serviceAccountClientId").asText()))
                .findFirst().orElseThrow();

        assertThat(texts(account.path("clientRoles").path("realm-management")))
                .containsExactlyInAnyOrder("view-users", "manage-users");
        assertThat(client(realm, SERVICE_ADMIN_CLIENT).get("standardFlowEnabled").asBoolean()).isFalse();
    }

    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @Test
    void eachRealm_signsInThroughItsOwnLoginTheme() {
        // One Keycloakify jar builds both (keycloak-theme/vite.config.ts); the admin variant is the visibly
        // different door the ticket asks for.
        assertThat(read(DEV).get("loginTheme").asText()).isEqualTo("asr-admin");
        assertThat(read(PREVIEW).get("loginTheme").asText()).isEqualTo("asr-admin");
        assertThat(read(PARTICIPANT_DEV).get("loginTheme").asText()).isEqualTo("keycloakify-starter");
    }

    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @Test
    void theParticipantRealm_definesNoAdminRole_inEitherCopy() {
        for (var path : List.of(PARTICIPANT_DEV, PARTICIPANT_PREVIEW)) {
            assertThat(names(read(path).path("roles").path("realm"), "name"))
                    .as("administrators live in the Admin Realm only: %s", path.getFileName())
                    .doesNotContain(Roles.ASSOCIATION_ADMIN);
        }
    }

    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @Test
    void anAdministrator_hasNoParticipantRealmAccount_inEitherCopy() {
        var admins = users(read(DEV)).stream().filter(user -> !user.has("serviceAccountClientId")).toList();
        assertThat(admins).as("precondition: the Admin Realm seeds at least one person").isNotEmpty();

        for (var path : List.of(PARTICIPANT_DEV, PARTICIPANT_PREVIEW)) {
            var participants = users(read(path));
            for (var field : List.of("username", "email")) {
                assertThat(participants.stream().map(user -> user.path(field).asText()).toList())
                        .as("administrators sign in to the admin portal only: %s %s", path.getFileName(), field)
                        .doesNotContainAnyElementsOf(admins.stream().map(user -> user.get(field).asText()).toList());
            }
        }
    }

    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @Test
    void thePreviewCopy_differsOnlyInSecrets_thePreviewOrigin_andSmtp() {
        var dev = read(DEV);
        var preview = read(PREVIEW);

        assertThat(client(preview, PORTAL_CLIENT).get("secret").asText())
                .isEqualTo("${ASR_ADMIN_PORTAL_CLIENT_SECRET}");
        assertThat(client(preview, SERVICE_ADMIN_CLIENT).get("secret").asText())
                .isEqualTo("${ASR_ADMIN_REALM_SERVICE_ADMIN_CLIENT_SECRET}");
        assertThat(texts(client(preview, PORTAL_CLIENT).get("redirectUris"))).contains(PREVIEW_ORIGIN);
        assertThat(preview.path("smtpServer").path("host").asText()).isEqualTo("mailpit.mailpit.svc");

        var normalised = (ObjectNode) preview.deepCopy();
        normalised.set("smtpServer", dev.get("smtpServer"));
        for (var clientId : List.of(PORTAL_CLIENT, SERVICE_ADMIN_CLIENT)) {
            client(normalised, clientId).set("secret", client(dev, clientId).get("secret"));
        }
        var portal = client(normalised, PORTAL_CLIENT);
        portal.set("redirectUris", client(dev, PORTAL_CLIENT).get("redirectUris"));
        ((ObjectNode) portal.get("attributes")).set("post.logout.redirect.uris",
                client(dev, PORTAL_CLIENT).path("attributes").get("post.logout.redirect.uris"));

        assertThat(normalised).as("every other byte of the two copies must match").isEqualTo(dev);
    }

    /// An environment copy (`envs/<env>/keycloak/realms/`, TDR-INLANDBASE-0023) is the preview copy with that
    /// environment's admin portal host and Mailpit namespace in place of preview's; acc's administrator also takes a
    /// vaulted password.
    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = { "dev", "tst", "acc" })
    void anEnvironmentCopy_isThePreviewCopyWithItsOwnCoordinates(String environment) throws IOException {
        var copy = Files.readString(ModuleFiles
                .at("../infrastructure/azure-cluster/envs/" + environment + "/keycloak/realms/asr-admin-realm.json"));
        var previewToEnvironment = Map.of(
                "asr-admin.preview.inlandbase.com", "asr-admin." + environment + ".preview.inlandbase.com",
                "mailpit.mailpit.svc", "mailpit.mailpit-" + environment + ".svc");

        var inPreviewCoordinates = copy;
        for (var coordinate : previewToEnvironment.entrySet()) {
            assertThat(copy).as("%s names preview's %s", environment, coordinate.getKey())
                    .doesNotContain(coordinate.getKey());
            inPreviewCoordinates = inPreviewCoordinates.replace(coordinate.getValue(), coordinate.getKey());
        }
        var preview = read(PREVIEW);
        var expected = "acc".equals(environment) ? AccRealms.fromPreview("asr-admin-realm.json", preview) : preview;
        assertThat(MAPPER.readTree(inPreviewCoordinates)).isEqualTo(expected);
    }

    /// acc's one administrator signs in with a password from Key Vault, never one committed with the realm.
    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @Test
    void accsAdministrator_isTheOnlyPerson_andHasAVaultedPassword() {
        var acc = read(ModuleFiles.at("../infrastructure/azure-cluster/envs/acc/keycloak/realms/asr-admin-realm.json"));

        var people = users(acc).stream().filter(user -> !user.has("serviceAccountClientId")).toList();
        assertThat(people).extracting(user -> user.get("username").asText()).containsExactly(AccRealms.ADMINISTRATOR);
        var credentials = people.getFirst().get("credentials");
        assertThat(credentials).hasSize(1);
        assertThat(credentials.get(0).get("value").asText()).isEqualTo(AccRealms.ADMINISTRATOR_PASSWORD);
        assertThat(credentials.get(0).has("secretData")).as("no committed password hash").isFalse();
    }

    private static ObjectNode client(JsonNode realm, String clientId) {
        for (var client : realm.get("clients")) {
            if (clientId.equals(client.get("clientId").asText())) {
                return (ObjectNode) client;
            }
        }
        throw new AssertionError("no client " + clientId);
    }

    private static List<JsonNode> users(JsonNode realm) {
        var users = new ArrayList<JsonNode>();
        realm.get("users").forEach(users::add);
        return users;
    }

    private static List<String> names(JsonNode array, String field) {
        var names = new ArrayList<String>();
        array.forEach(node -> names.add(node.get(field).asText()));
        return names;
    }

    private static List<String> texts(JsonNode array) {
        var texts = new ArrayList<String>();
        array.forEach(node -> texts.add(node.asText()));
        return texts;
    }

    private static final String ENVIRONMENTS = "../infrastructure/azure-cluster/envs";

    /// Where realm exports live: the dev-services copy, the preview copy and one copy per environment
    /// (TDR-INLANDBASE-0023). Environments are discovered, so a new `envs/<env>/keycloak/realms` is swept without
    /// touching this test. Without the deployment material ([DeploymentTree]) only the dev-services copy exists.
    static List<String> realmDirectories() throws IOException {
        if (!DeploymentTree.present()) {
            return List.of("src/dev-services/keycloak");
        }
        var directories = new ArrayList<>(List.of("src/dev-services/keycloak",
                "../infrastructure/azure-cluster/keycloak/realms"));
        try (var environments = Files.newDirectoryStream(ModuleFiles.at(ENVIRONMENTS), Files::isDirectory)) {
            for (var environment : environments) {
                var realms = environment.getFileName() + "/keycloak/realms";
                if (Files.isDirectory(ModuleFiles.at(ENVIRONMENTS).resolve(realms))) {
                    directories.add(ENVIRONMENTS + "/" + realms);
                }
            }
        }
        return directories;
    }

    /// The eHerkenning simulator realm only impersonates an external broker and sends no mail, so it declares no
    /// `smtpServer`. It is excluded by name, not by the absence of a sender, because filtering on a present `from` would
    /// silently drop any realm that lost its sender.
    private static final String SENDERLESS_REALM = "eherkenning-sim-realm.json";

    private static List<Path> allRealmExports() throws IOException {
        var exports = new ArrayList<Path>();
        for (var directory : realmDirectories()) {
            try (var files = Files.newDirectoryStream(ModuleFiles.at(directory), "*-realm.json")) {
                files.forEach(exports::add);
            }
        }
        return exports;
    }

    static List<Path> mailSendingRealmExports() throws IOException {
        var exports = allRealmExports().stream()
                .filter(file -> !file.getFileName().toString().equals(SENDERLESS_REALM)).toList();
        assertThat(exports).as("realm exports found under %s", realmDirectories()).isNotEmpty();
        return exports;
    }

    /// The sweep below must not shrink silently: both register realms are present in every location.
    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @Test
    void theRealmSweep_coversBothRegisterRealmsInEveryLocation() throws IOException {
        var found = mailSendingRealmExports().stream().map(Path::toString).toList();

        var directories = realmDirectories();
        assertThat(directories).as("the environments in use are discovered")
                .anyMatch(directory -> directory.contains("/envs/dev/"))
                .anyMatch(directory -> directory.contains("/envs/tst/"))
                .anyMatch(directory -> directory.contains("/envs/acc/"));
        for (var directory : directories) {
            for (var realm : List.of("asr-admin-realm.json", "asr-participant-realm.json")) {
                assertThat(found).as("swept realm exports")
                        .contains(ModuleFiles.at(directory).resolve(realm).toString());
            }
        }
    }

    private static final Pattern PLACEHOLDER = Pattern.compile("\\$\\{[A-Z_]+:([^}]*)}");

    /// A realm value as Keycloak's import resolves it with the variable unset: `${NAME:default}` becomes its default.
    private static String rendered(String value) {
        return PLACEHOLDER.matcher(value).replaceAll(match -> Matcher.quoteReplacement(match.group(1)));
    }

    /// Every realm export sends from the one sender, set per environment through ASR_MAIL_FROM_ADDRESS and
    /// ASR_MAIL_FROM_NAME and defaulting to the network's, so a Keycloak mail does not arrive from a bare address.
    @ParameterizedTest
    @MethodSource("mailSendingRealmExports")
    void everyRealmExport_renderedWithoutMailVariables_sendsFromTheDefaultSender(Path file) {
        var smtp = read(file).path("smtpServer");

        if (!file.toString().contains("/src/dev-services/")) { // Quarkus imports those over REST: no placeholders
            assertThat(smtp.path("from").asText()).as("sender placeholder in %s", file)
                    .isEqualTo("${ASR_MAIL_FROM_ADDRESS:noreply@inlandbase.com}");
            assertThat(smtp.path("fromDisplayName").asText()).as("sender name placeholder in %s", file)
                    .isEqualTo("${ASR_MAIL_FROM_NAME:Connected Trade Network}");
        }
        assertThat(rendered(smtp.path("from").asText())).as("rendered sender address in %s", file)
                .isEqualTo("noreply@inlandbase.com");
        assertThat(rendered(smtp.path("fromDisplayName").asText())).as("rendered sender name in %s", file)
                .isEqualTo("Connected Trade Network");
    }

    /// The kcc realm structure files (TDR-INLANDBASE-0090) and the environment values they are applied with.
    private static final String REALM_STRUCTURE_FILES = "../keycloak/realms";

    /// The retired sender domain stays out of every realm export, every kcc realm structure file with its environment
    /// values, and the service's property file. The kcc files are swept whole, `env/` included, because the structure
    /// check of `KeycloakConfigCliRealmIT` skips `env/` and a sender value lives there.
    @Test
    void noRealmExportOrPropertyFile_namesTheRetiredAsrDevSender() throws IOException {
        var files = new ArrayList<>(allRealmExports());
        files.add(ModuleFiles.at("src/main/resources/application.properties"));
        try (var structureFiles = Files.walk(ModuleFiles.at(REALM_STRUCTURE_FILES))) {
            structureFiles.filter(Files::isRegularFile).forEach(files::add);
        }
        assertThat(files).as("the sweep reaches the kcc environment values")
                .contains(ModuleFiles.at(REALM_STRUCTURE_FILES).resolve("env/dev.yaml"));

        for (var file : files) {
            assertThat(Files.readString(file)).as("retired sender in %s", file).doesNotContain("@asr.dev");
        }
    }

    private static JsonNode read(Path path) {
        try {
            return MAPPER.readTree(Files.readString(path));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
