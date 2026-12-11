package org.bdinetwork.asr.config;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.bdinetwork.asr.testsupport.SeededUsers;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// Every committed realm import keeps the CTN realms on email as username (ADR-00039) and addresses each seeded person
/// as `<username>@inlandbase.com`.
@EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
class SeededUserEmailRealmFilesTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    /// The seeded console administrator keeps the address it signs in with.
    private static final String CONSOLE_ADMIN = "realm@admin.nl";

    private static final List<String> EMAIL_AS_USERNAME_REALMS = List.of("asr-participant", "asr-admin");

    /// The realm files known when the rule was written; a glob that finds fewer has lost a copy.
    private static final int KNOWN_REALM_FILES = 12;

    /// Every committed realm import: the dev-services files and each `realms/` copy under the infrastructure.
    private static final List<String> REALM_FILES = globRealmFiles();

    /// Acc's real members are imported alongside its realm file.
    private static final String ACC_MEMBERS = "../infrastructure/azure-cluster/envs/acc/keycloak/ctn-members.json";

    @Test
    void everyCommittedRealmImport_isFound() {
        assertThat(REALM_FILES).hasSizeGreaterThanOrEqualTo(KNOWN_REALM_FILES);
    }

    @Test
    void emailAsUsernameFlag_isOnForQuarkusAndAsrAdmin_andOffForEherkenningSim() {
        var wrong = new ArrayList<String>();
        for (var file : REALM_FILES) {
            var realm = read(file);
            var name = realm.get("realm").asText();
            var flag = realm.path("registrationEmailAsUsername").asBoolean(false);
            if (flag != EMAIL_AS_USERNAME_REALMS.contains(name)) {
                wrong.add(file + " (" + name + ": " + flag + ")");
            }
        }

        assertThat(wrong).as("realm files with the wrong registrationEmailAsUsername").isEmpty();
    }

    @Test
    void everySeededPerson_isAddressedAsUsernameAtInlandbase() {
        var wrong = new ArrayList<String>();
        var checked = 0;
        for (var file : allUserFiles()) {
            for (var user : read(file).path("users")) {
                var username = user.get("username").asText();
                if (user.has("serviceAccountClientId") || CONSOLE_ADMIN.equals(username)) {
                    continue;
                }
                checked++;
                var email = user.path("email").asText("");
                // A person who signs in with an email address is addressed at it, as the console administrator is:
                // the eHerkenning simulator's demo identity is presented by its address, so that is its username.
                var expected = username.contains("@") ? username : SeededUsers.emailOf(username);
                if (!email.equals(expected)) {
                    wrong.add(file + ": " + username + " -> '" + email + "'");
                }
            }
        }

        assertThat(checked).as("persons examined").isPositive();
        assertThat(wrong).as("persons not addressed as <username>@%s, or at their email-address username",
                SeededUsers.EMAIL_DOMAIN).isEmpty();
    }

    @Test
    void serviceAccounts_carryNoEmail() {
        var wrong = new ArrayList<String>();
        for (var file : allUserFiles()) {
            for (var user : read(file).path("users")) {
                if (user.has("serviceAccountClientId") && user.has("email")) {
                    wrong.add(file + ": " + user.get("username").asText());
                }
            }
        }

        assertThat(wrong).isEmpty();
    }

    @Test
    void theConsoleAdministrator_keepsItsUsernameAndEmail() {
        var admin = new ArrayList<JsonNode>();
        for (var file : allUserFiles()) {
            for (var user : read(file).path("users")) {
                if (CONSOLE_ADMIN.equals(user.get("username").asText())) {
                    admin.add(user);
                }
            }
        }

        assertThat(admin).isNotEmpty()
                .allSatisfy(user -> assertThat(user.get("email").asText()).isEqualTo(CONSOLE_ADMIN));
    }

    private static List<String> globRealmFiles() {
        var found = new ArrayList<String>();
        collectRealmFiles("src/dev-services/keycloak", false, found);
        collectRealmFiles("../infrastructure/azure-cluster", true, found);
        found.sort(null);
        return List.copyOf(found);
    }

    private static void collectRealmFiles(String directory, boolean inRealmsDirectoryOnly, List<String> found) {
        var root = ModuleFiles.at(directory);
        try (var paths = Files.walk(root)) {
            paths.filter(path -> path.getFileName().toString().endsWith("-realm.json"))
                    .filter(path -> !inRealmsDirectoryOnly || path.toString().contains("/realms/"))
                    .filter(path -> !path.toString().contains("node_modules"))
                    .forEach(path -> found.add(ModuleFiles.at("").relativize(path).toString()));
        } catch (IOException e) {
            throw new UncheckedIOException(root.toString(), e);
        }
    }

    private static List<String> allUserFiles() {
        var files = new ArrayList<>(REALM_FILES);
        files.add(ACC_MEMBERS);
        return files;
    }

    private static JsonNode read(String moduleRelativePath) {
        Path path = ModuleFiles.at(moduleRelativePath);
        try {
            return MAPPER.readTree(path.toFile());
        } catch (IOException e) {
            throw new UncheckedIOException(path.toString(), e);
        }
    }
}
