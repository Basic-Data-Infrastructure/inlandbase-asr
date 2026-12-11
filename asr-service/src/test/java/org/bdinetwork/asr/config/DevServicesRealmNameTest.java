package org.bdinetwork.asr.config;

import java.io.IOException;
import java.io.Reader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Properties;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.condition.EnabledIf;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// Which realm each app's default OIDC tenant reaches in `quarkus:dev`, whichever app starts the shared Keycloak dev
/// container. The app that starts it aims `auth-server-url` at the realm of its first `realm-path` file; an app that
/// joins it through shared-container discovery knows no realm files and falls back to `realm-name`, default `quarkus`.
/// So the two must name the same realm, or the second app to start signs in against a realm that does not exist.
class DevServicesRealmNameTest {

    private static final String REALM_NAME = "%dev.quarkus.keycloak.devservices.realm-name";
    private static final String REALM_PATH = "%dev.quarkus.keycloak.devservices.realm-path";
    private static final String QUARKUS_DEFAULT_REALM_NAME = "quarkus";

    @ParameterizedTest
    @ValueSource(strings = { ".", "../asr-participant-portal", "../asr-admin-portal" })
    @DisplayName("joining app's realm-name = starting app's first realm file")
    void devRealmName_isTheRealmOfTheFirstDevRealmFile(String module) throws IOException {
        var moduleDirectory = ModuleFiles.at(module);
        var properties = load(moduleDirectory.resolve("src/main/resources/application.properties"));

        assertThat(properties.getProperty(REALM_NAME, QUARKUS_DEFAULT_REALM_NAME))
                .as("%s in %s", REALM_NAME, moduleDirectory)
                .isEqualTo(realmOfFirstRealmFile(properties.getProperty(REALM_PATH), moduleDirectory));
    }

    /// `java.util.Properties` keeps the last of two duplicate keys, so the test above cannot see a duplicate line.
    @ParameterizedTest
    @ValueSource(strings = { ".", "../asr-participant-portal", "../asr-admin-portal" })
    @DisplayName("exactly one dev realm-name line per module")
    void devRealmName_isDeclaredExactlyOnce(String module) throws IOException {
        var file = ModuleFiles.at(module).resolve("src/main/resources/application.properties");

        assertThat(Files.readAllLines(file).stream().filter(line -> line.startsWith(REALM_NAME + "=")))
                .as("%s lines in %s", REALM_NAME, file).hasSize(1);
    }

    @ParameterizedTest
    @ValueSource(strings = { "src/main/resources/application.properties", "compose-devservices.yml",
            "../asr-participant-portal/src/main/resources/application.properties",
            "../asr-admin-portal/src/main/resources/application.properties" })
    @DisplayName("no dev comment claims the start order does not matter")
    void devConfig_doesNotClaimEitherStartOrderWorks(String path) throws IOException {
        assertThat(Files.readString(ModuleFiles.at(path)).toLowerCase()).doesNotContain("either start order")
                .doesNotContain("whichever of the three starts first");
    }

    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @ParameterizedTest
    @ValueSource(strings = { "asr-service/README.md", "inlandbase/docs/arc42/07-deployment/dev-demo-walkthrough.md" })
    @DisplayName("the dev docs state the start order rule")
    void devDocs_stateTheStartOrderRule(String repositoryPath) throws IOException {
        // Repository-root paths, so DocReferenceLinkTest checks the walkthrough reference instead of misreading it.
        var doc = ModuleFiles.at("..").resolve(repositoryPath);
        assertThat(Files.readString(doc).toLowerCase()).contains("start asr-service first");
    }

    /// Dev mode runs with the module directory as `user.dir`, so both `${user.dir}/…` and a bare relative path resolve
    /// against it.
    private static String realmOfFirstRealmFile(String realmPaths, Path moduleDirectory) throws IOException {
        assertThat(realmPaths).as("%s in %s", REALM_PATH, moduleDirectory).isNotBlank();
        var firstFile = realmPaths.split(",")[0].strip().replace("${user.dir}/", "");
        var realmFile = moduleDirectory.resolve(firstFile).normalize();
        return new ObjectMapper().readTree(Files.readString(realmFile)).get("realm").asText();
    }

    private static Properties load(Path file) throws IOException {
        var properties = new Properties();
        try (Reader reader = Files.newBufferedReader(file)) {
            properties.load(reader);
        }
        return properties;
    }
}
