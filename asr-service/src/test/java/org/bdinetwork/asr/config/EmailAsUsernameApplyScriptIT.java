package org.bdinetwork.asr.config;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.bdinetwork.asr.testsupport.KeycloakAdmin;
import org.bdinetwork.asr.testsupport.KeycloakScripts;
import org.bdinetwork.asr.testsupport.KeycloakScripts.ScriptRun;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.bdinetwork.asr.testsupport.SeededUsers;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

import static org.assertj.core.api.Assertions.assertThat;

/// A live realm predates email as username (ADR-00039) and a realm import never updates it, so the rollout script is
/// what reaches it: it writes the seeded users' addresses, then flips the flag on the two CTN realms, and a second run
/// changes nothing.
///
/// @implNote The test puts the realms back into their earlier state (flag off, other addresses) through the admin API
///           before each run, so it runs on a Keycloak of its own. Outside Quarkus the Keycloak admin client has no REST
///           client to run on, so the admin API is called over plain HTTP.
@Tag("requires-database")
@EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
class EmailAsUsernameApplyScriptIT {

    private static final String SCRIPT = "../infrastructure/azure-cluster/keycloak/apply-email-as-username.sh";

    private static final List<String> REALMS = List.of("asr-participant", "asr-admin", "eherkenning-sim");

    private static final String BYSTANDER = "bystander";
    private static final String BYSTANDER_EMAIL = "bystander@elsewhere.example";
    private static final String CONSOLE_ADMIN = "realm@admin.nl";

    private static final ObjectMapper JSON = new ObjectMapper();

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
                .withCopyFileToContainer(realmFile("eherkenning-sim-realm.json"),
                        "/opt/keycloak/data/import/eherkenning-sim-realm.json")
                .withCommand("start-dev", "--import-realm")
                .waitingFor(Wait.forHttp("/realms/eherkenning-sim").forPort(8080)
                        .withStartupTimeout(Duration.ofMinutes(3)));
        container.start();
        keycloakUrl = "http://" + container.getHost() + ":" + container.getMappedPort(8080);
    }

    @AfterAll
    static void stopOwnKeycloak() {
        container.stop();
    }

    /// Puts every realm back to the state of an environment that predates the change: the flag off, the seeded people
    /// on an address of their own, and one person the realm files do not name.
    @BeforeEach
    void restoreTheEarlierState() throws Exception {
        for (var realm : REALMS) {
            setFlag(realm, false);
            for (var user : seededPeople(realm)) {
                var username = user.get("username").asText();
                var found = findUser(realm, username);
                if (found != null && !CONSOLE_ADMIN.equals(username)) {
                    var localPart = username.split("@", 2)[0];
                    ((ObjectNode) found).put("email", "earlier-" + localPart + "@elsewhere.example");
                    KeycloakAdmin.admin(keycloakUrl, "PUT",
                            "/admin/realms/" + realm + "/users/" + found.get("id").asText(), found.toString());
                }
            }
        }
        if (findUser("asr-participant", BYSTANDER) == null) {
            KeycloakAdmin.admin(keycloakUrl, "POST", "/admin/realms/asr-participant/users",
                    "{\"username\":\"" + BYSTANDER + "\",\"enabled\":true,\"email\":\""
                            + BYSTANDER_EMAIL + "\"}");
        }
    }

    @Test
    void theDryRun_printsEveryIntendedChange_andWritesNothing() throws Exception {
        var run = runScript("--dry-run");

        assertThat(run.exitCode()).as(run.output()).isZero();
        assertThat(run.output()).contains("DRY RUN",
                "user asr-participant/mira: email earlier-mira@elsewhere.example -> mira@inlandbase.com",
                "user asr-admin/anneke: email earlier-anneke@elsewhere.example -> anneke@inlandbase.com",
                "realm asr-participant: registrationEmailAsUsername false -> true",
                "realm asr-admin: registrationEmailAsUsername false -> true",
                "realm eherkenning-sim: registrationEmailAsUsername false (not touched)");
        assertThat(flag("asr-participant")).isFalse();
        assertThat(flag("asr-admin")).isFalse();
        assertThat(emailOf("asr-participant", "mira")).isEqualTo("earlier-mira@elsewhere.example");
    }

    @Test
    void theApplyRun_writesEmailsBeforeTheFlag_touchesOnlySeededPeople_andASecondRunChangesNothing() throws Exception {
        var consoleAdminEmail = emailOf("asr-participant", CONSOLE_ADMIN);

        var first = runScript();

        assertThat(first.exitCode()).as(first.output()).isZero();
        assertThat(first.output()).contains("rewrites that user's",
                "user asr-participant/mira: email earlier-mira@elsewhere.example -> mira@inlandbase.com",
                "realm asr-participant: registrationEmailAsUsername false -> true",
                "verify asr-participant/mira: found by its short username",
                "verify asr-admin/anneke: found by its short username");
        assertThat(first.output().indexOf("user asr-participant/mira: email"))
                .as("emails are written before the flag flips")
                .isLessThan(first.output().indexOf("realm asr-participant: registrationEmailAsUsername false -> true"));
        assertThat(flag("asr-participant")).isTrue();
        assertThat(flag("asr-admin")).isTrue();
        assertThat(flag("eherkenning-sim")).as("a simulated external IdP keeps its flag").isFalse();
        for (var realm : REALMS) {
            for (var user : seededPeople(realm)) {
                var username = user.get("username").asText();
                if (!CONSOLE_ADMIN.equals(username) && findUser(realm, username) != null) {
                    assertThat(emailOf(realm, username)).as("%s/%s", realm, username)
                            .isEqualTo(SeededUsers.emailOf(username));
                }
            }
        }
        assertThat(emailOf("asr-participant", BYSTANDER)).isEqualTo(BYSTANDER_EMAIL);
        assertThat(findUser("asr-participant", BYSTANDER)).as("the bystander keeps its username").isNotNull();
        assertThat(emailOf("asr-participant", CONSOLE_ADMIN)).isEqualTo(consoleAdminEmail);

        var second = runScript();

        assertThat(second.exitCode()).as(second.output()).isZero();
        assertThat(second.output()).contains("no changes");
        assertThat(second.output()).doesNotContain(" -> ");
    }

    @Test
    void aWrongAdminPassword_failsTheRun_insteadOfReadingAsNoChanges() throws Exception {
        var run = runScriptAs("not-the-password");

        assertThat(run.exitCode()).as(run.output()).isEqualTo(1);
        assertThat(run.output()).contains("cannot obtain an admin token").doesNotContain("no changes", "skipped");
        assertThat(flag("asr-participant")).isFalse();
    }

    @Test
    void aRealmWhoseFlagIsAlreadyOn_isRefusedItsEmailWrites() throws Exception {
        setFlag("asr-participant", true);

        var run = runScript();

        assertThat(run.exitCode()).as(run.output()).isEqualTo(1);
        assertThat(run.output()).contains("NOT written: registrationEmailAsUsername is already on");
        assertThat(emailOf("asr-participant", "mira")).isEqualTo("earlier-mira@elsewhere.example");
    }

    private static List<JsonNode> seededPeople(String realm) throws IOException {
        var file = ModuleFiles.at("src/dev-services/keycloak/" + realm + "-realm.json");
        var people = new ArrayList<JsonNode>();
        for (var user : JSON.readTree(file.toFile()).path("users")) {
            if (!user.has("serviceAccountClientId")) {
                people.add(user);
            }
        }
        return people;
    }

    private static MountableFile realmFile(String name) {
        return MountableFile.forHostPath(ModuleFiles.at("src/dev-services/keycloak/" + name));
    }

    private static ScriptRun runScript(String... arguments) throws IOException, InterruptedException {
        return runScriptAs("admin", arguments);
    }

    private static ScriptRun runScriptAs(String adminPassword, String... arguments)
            throws IOException, InterruptedException {
        var environment = Map.of("KEYCLOAK_URL", keycloakUrl, "KC_ADMIN_USER", "admin", "KC_ADMIN_PASSWORD",
                adminPassword);
        var scriptArguments = new ArrayList<>(List.of("dev"));
        scriptArguments.addAll(List.of(arguments));
        return KeycloakScripts.run(SCRIPT, environment, scriptArguments);
    }

    private static boolean flag(String realm) throws IOException, InterruptedException {
        return KeycloakAdmin.admin(keycloakUrl, "GET", "/admin/realms/" + realm).path("registrationEmailAsUsername")
                .asBoolean(false);
    }

    private static void setFlag(String realm, boolean value) throws IOException, InterruptedException {
        var representation = (ObjectNode) KeycloakAdmin.admin(keycloakUrl, "GET", "/admin/realms/" + realm);
        representation.put("registrationEmailAsUsername", value);
        KeycloakAdmin.admin(keycloakUrl, "PUT", "/admin/realms/" + realm, representation.toString());
    }

    /// The user named exactly `username`, or null when the realm has none.
    private static @Nullable JsonNode findUser(String realm, String username) throws IOException, InterruptedException {
        var users = KeycloakAdmin.admin(keycloakUrl, "GET", "/admin/realms/" + realm + "/users?exact=true&username="
                + URLEncoder.encode(username, StandardCharsets.UTF_8));
        return users.isEmpty() ? null : users.get(0);
    }

    private static String emailOf(String realm, String username) throws IOException, InterruptedException {
        var user = findUser(realm, username);
        if (user == null) {
            throw new AssertionError("no user " + realm + "/" + username);
        }
        return user.path("email").asText();
    }
}
