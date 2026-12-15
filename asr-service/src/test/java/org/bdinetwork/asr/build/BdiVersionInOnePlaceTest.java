package org.bdinetwork.asr.build;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// A test that the application builds on one BDI version: `bdi.version` in `.mvn/maven.config` (BDI Core and BDI
/// Marketplace share one version, TDR-CORE-0116), which every `org.bdinetwork` Maven dependency uses and every
/// `@basic-data-infrastructure/*` portal package repeats.
///
/// @implNote npm cannot read a Maven property, so each portal's and the Keycloak theme's `package.json` names the
///           version again; this class finds one that was not moved with the rest.
class BdiVersionInOnePlaceTest {

    private static final Path REPOSITORY_ROOT = ModuleFiles.at("..");

    private static final Pattern BDI_VERSION = Pattern.compile("(?m)^-Dbdi\\.version=(\\S+)$");

    private static final Pattern DEPENDENCY = Pattern.compile("<dependency>(.*?)</dependency>", Pattern.DOTALL);

    private static final Pattern VERSION = Pattern.compile("<version>([^<]*)</version>");

    private static final String BDI_PACKAGE_SCOPE = "@basic-data-infrastructure/";

    @Test
    @DisplayName("maven.config sets one published BDI version")
    void mavenConfig_setsOnePublishedVersion() throws IOException {
        assertThat(bdiVersion()).as("bdi.version in .mvn/maven.config").matches("\\d+\\.\\d+\\.\\d+(-rc\\.\\d+)?");
    }

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = { "asr-service", "asr-admin-portal", "asr-participant-portal" })
    @DisplayName("every BDI Maven dependency uses bdi.version")
    void bdiDependencies_useTheBdiVersion(String module) throws IOException {
        Map<String, String> versions = bdiDependencyVersions(Files.readString(REPOSITORY_ROOT.resolve(module)
                .resolve("pom.xml")));

        assertThat(versions).as("org.bdinetwork dependencies of " + module).isNotEmpty();
        assertThat(versions).as("their versions").allSatisfy((artifact, version) -> assertThat(version).as(artifact)
                .isEqualTo("${bdi.version}"));
    }

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = { "asr-admin-portal/src/main/webui", "asr-participant-portal/src/main/webui",
            "keycloak-theme" })
    @DisplayName("every BDI portal package is at bdi.version")
    void bdiPackages_areAtTheBdiVersion(String packageDirectory) throws IOException {
        JsonNode manifest = new ObjectMapper().readTree(REPOSITORY_ROOT.resolve(packageDirectory)
                .resolve("package.json").toFile());
        List<String> mismatches = new ArrayList<>();
        int packages = 0;
        for (String section : List.of("dependencies", "devDependencies")) {
            for (var entry : manifest.path(section).properties()) {
                if (entry.getKey().startsWith(BDI_PACKAGE_SCOPE)) {
                    packages++;
                    if (!entry.getValue().asText().equals(bdiVersion())) {
                        mismatches.add(entry.getKey() + "@" + entry.getValue().asText());
                    }
                }
            }
        }

        assertThat(packages).as("BDI packages of " + packageDirectory).isPositive();
        assertThat(mismatches).as("BDI packages of " + packageDirectory + " not at " + bdiVersion()).isEmpty();
    }

    @Test
    @DisplayName("a BDI dependency at another version is caught")
    void bdiDependencyVersions_catchAnotherVersion() {
        String pom = """
                <dependencies>
                    <dependency>
                        <groupId>org.bdinetwork</groupId>
                        <artifactId>bdi-core-runtime</artifactId>
                        <version>${revision}</version>
                    </dependency>
                    <dependency>
                        <groupId>io.quarkus</groupId>
                        <artifactId>quarkus-rest</artifactId>
                    </dependency>
                </dependencies>
                """;

        assertThat(bdiDependencyVersions(pom)).containsExactly(Map.entry("bdi-core-runtime", "${revision}"));
    }

    private static String bdiVersion() throws IOException {
        Matcher matcher = BDI_VERSION.matcher(Files.readString(REPOSITORY_ROOT.resolve(".mvn/maven.config")));
        assertThat(matcher.find()).as("-Dbdi.version=… in .mvn/maven.config").isTrue();
        return matcher.group(1);
    }

    /// @return each `org.bdinetwork` dependency's artifactId with its declared version, `none` when it declares none
    private static Map<String, String> bdiDependencyVersions(String pom) {
        Map<String, String> versions = new TreeMap<>();
        Matcher dependency = DEPENDENCY.matcher(pom);
        while (dependency.find()) {
            String block = dependency.group(1);
            if (block.contains("<groupId>org.bdinetwork</groupId>")) {
                Matcher artifact = Pattern.compile("<artifactId>([^<]*)</artifactId>").matcher(block);
                Matcher version = VERSION.matcher(block);
                versions.merge(artifact.find() ? artifact.group(1) : "?", version.find() ? version.group(1) : "none",
                        (first, second) -> first.equals(second) ? first : first + ", " + second);
            }
        }
        return versions;
    }
}
