package org.bdinetwork.asr.config;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.dataformat.yaml.YAMLFactory;

import static org.assertj.core.api.Assertions.assertThat;

/// Guards the one Keycloak version: `<keycloak.version>` and `<revision>` in the root `pom.xml` name the `bdi/keycloak`
/// image tag (`<keycloak.version>-<revision>`), every deploy-side reference repeats it, and the DevServices image pins
/// in the three `application.properties` files repeat it as a literal that Quarkus config cannot read from the pom. A
/// bump of one without the others would run tests against a Keycloak other than the one that is shipped.
class KeycloakVersionPinTest {

    private static final ObjectMapper YAML = new ObjectMapper(new YAMLFactory());
    private static final Pattern POM_VERSION = Pattern.compile("<keycloak\\.version>([^<]+)</keycloak\\.version>");
    private static final Pattern POM_REVISION = Pattern.compile("<revision>([^<]+)</revision>");
    private static final Pattern DEVSERVICES_IMAGE = Pattern
            .compile("(?m)^(?:%dev\\.)?quarkus\\.keycloak\\.devservices\\.image-name=(\\S+)$");
    private static final List<String> PROPERTY_FILES = List.of(
            "src/main/resources/application.properties",
            "../asr-participant-portal/src/main/resources/application.properties",
            "../asr-admin-portal/src/main/resources/application.properties");
    private static final Pattern CLUSTER_IMAGE = Pattern.compile("bdi/keycloak:(\\S+)");
    private static final List<String> CLUSTER_MANIFESTS = List.of(
            "../infrastructure/azure-cluster/keycloak/deployment.yaml",
            "../infrastructure/azure-cluster/envs/components/keycloak/master-users.yaml");

    @Test
    @DisplayName("every DevServices Keycloak image pin carries the root pom's keycloak.version")
    void devServicesImagePins_matchThePomVersion() throws IOException {
        var expectedVersion = pomKeycloakVersion();

        for (var propertyFile : PROPERTY_FILES) {
            var matcher = DEVSERVICES_IMAGE.matcher(Files.readString(ModuleFiles.at(propertyFile)));
            var found = false;
            while (matcher.find()) {
                found = true;
                assertThat(matcher.group(1))
                        .as("DevServices Keycloak image in %s", propertyFile)
                        .isEqualTo("quay.io/keycloak/keycloak:" + expectedVersion);
            }
            assertThat(found).as("%s pins a DevServices Keycloak image", propertyFile).isTrue();
        }
    }

    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @Test
    @DisplayName("every cluster manifest's bdi/keycloak image tag is keycloak.version-revision")
    void clusterManifestImageTags_matchThePomVersionAndRevision() throws IOException {
        var expectedTag = pomImageTag();

        for (var manifest : CLUSTER_MANIFESTS) {
            var matcher = CLUSTER_IMAGE.matcher(Files.readString(ModuleFiles.at(manifest)));
            var found = false;
            while (matcher.find()) {
                found = true;
                assertThat(matcher.group(1))
                        .as("bdi/keycloak image tag in %s", manifest)
                        .isEqualTo(expectedTag);
            }
            assertThat(found).as("%s references the bdi/keycloak image", manifest).isTrue();
        }
    }

    @Test
    @DisplayName("the chart's default image tag is keycloak.version-revision and appVersion is the upstream version")
    void chartDefaults_matchThePom() throws IOException {
        assertThat(yamlValue("../charts/bdi-keycloak/values.yaml", "/image/tag"))
                .as("charts/bdi-keycloak/values.yaml image.tag")
                .isEqualTo(pomImageTag());
        assertThat(yamlValue("../charts/bdi-keycloak/Chart.yaml", "/appVersion"))
                .as("charts/bdi-keycloak/Chart.yaml appVersion")
                .isEqualTo(pomKeycloakVersion());
    }

    @Test
    @DisplayName("each chart environment overlay's image tag is the pom tag, suffixed with the environment unless preview")
    void chartEnvironmentOverlays_matchThePom() throws IOException {
        for (var env : List.of("preview", "dev", "tst", "acc")) {
            assertThat(yamlValue("../charts/bdi-keycloak/ci/" + env + "-values.yaml", "/image/tag"))
                    .as("charts/bdi-keycloak/ci/%s-values.yaml image.tag", env)
                    .isEqualTo(pomImageTag() + envSuffix(env));
        }
    }

    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @Test
    @DisplayName("each environment's coordinates carry the pom tag suffixed with the environment")
    void environmentCoordinates_matchThePom() throws IOException {
        for (var env : List.of("dev", "tst", "acc")) {
            assertThat(yamlValue("../infrastructure/azure-cluster/envs/" + env + "/coordinates/coordinates.yaml",
                    "/data/keycloakImageTag"))
                    .as("keycloakImageTag in the %s coordinates", env)
                    .isEqualTo(pomImageTag() + "-" + env);
        }
    }

    @EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
    @Test
    @DisplayName("preview-lib.sh computes the bdi/keycloak image from the pom's keycloak.version and revision")
    void previewLib_computesTheImageFromThePom() throws Exception {
        // An ambient value would mask drift, because preview-lib.sh lets either variable override the pom.
        var image = sourceAndPrint("../preview-lib.sh",
                "preview_select_env preview && printf %s \"$KC_IMAGE\"", "KC_VERSION", "KC_REVISION");
        assertThat(image)
                .as("KC_IMAGE that preview-lib.sh computes")
                .isEqualTo("bdi/keycloak:" + pomImageTag());
    }

    private static String sourceAndPrint(String scriptPath, String command, String... envToRemove) throws Exception {
        var script = ModuleFiles.at(scriptPath).toAbsolutePath().normalize();
        var builder = new ProcessBuilder("bash", "-c", "source \"$1\" && " + command, "bash", script.toString());
        for (var env : envToRemove) {
            builder.environment().remove(env);
        }
        var process = builder.start();
        var finished = process.waitFor(30, TimeUnit.SECONDS);
        if (!finished) {
            process.destroyForcibly();
        }
        assertThat(finished).as("sourcing %s finishes", scriptPath).isTrue();
        var stdout = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        var stderr = new String(process.getErrorStream().readAllBytes(), StandardCharsets.UTF_8);
        assertThat(process.exitValue()).as("sourcing %s exits 0: %s", scriptPath, stderr).isZero();
        return stdout;
    }

    private static String envSuffix(String env) {
        return "preview".equals(env) ? "" : "-" + env;
    }

    /// Reads the scalar at a JSON pointer, so a same-named key elsewhere in the file cannot be mistaken for it.
    private static String yamlValue(String file, String pointer) throws IOException {
        var node = YAML.readTree(Files.readString(ModuleFiles.at(file))).at(pointer);
        assertThat(node.isTextual()).as("%s declares %s as a string", file, pointer).isTrue();
        return node.asText();
    }

    private static String pomImageTag() throws IOException {
        var matcher = POM_REVISION.matcher(Files.readString(ModuleFiles.at("../pom.xml")));
        assertThat(matcher.find()).as("root pom.xml declares <revision>").isTrue();
        return pomKeycloakVersion() + "-" + matcher.group(1).trim();
    }

    private static String pomKeycloakVersion() throws IOException {
        var matcher = POM_VERSION.matcher(Files.readString(ModuleFiles.at("../pom.xml")));
        assertThat(matcher.find()).as("root pom.xml declares <keycloak.version>").isTrue();
        return matcher.group(1).trim();
    }
}
