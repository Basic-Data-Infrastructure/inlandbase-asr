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

/// A test that the application names its BDI Core and BDI Marketplace versions once each, as `bdi-core.version` and
/// `bdi-marketplace.version` in `.mvn/maven.config` (TDR-INLANDBASE-0103). Every `bdi-marketplace-*` Maven dependency
/// uses the second; every other `org.bdinetwork` dependency and every `@basic-data-infrastructure/*` package the first.
///
/// @implNote npm cannot read a Maven property, so each portal's and the Keycloak theme's `package.json` names the BDI
///           Core version again; this class finds one that was not moved with the rest.
class BdiVersionsTest {

    private static final Path REPOSITORY_ROOT = ModuleFiles.at("..");

    private static final String BDI_CORE_VERSION = "bdi-core.version";

    private static final String BDI_MARKETPLACE_VERSION = "bdi-marketplace.version";

    private static final String BDI_MARKETPLACE_ARTIFACT_PREFIX = "bdi-marketplace-";

    private static final Pattern DEPENDENCY = Pattern.compile("<dependency>(.*?)</dependency>", Pattern.DOTALL);

    private static final Pattern VERSION = Pattern.compile("<version>([^<]*)</version>");

    private static final String BDI_PACKAGE_SCOPE = "@basic-data-infrastructure/";

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = { BDI_CORE_VERSION, BDI_MARKETPLACE_VERSION })
    @DisplayName("maven.config sets each BDI version once, to a published version")
    void mavenConfig_setsEachVersionOnceToAPublishedVersion(String property) throws IOException {
        assertThat(mavenConfigVersion(property)).as(property + " in .mvn/maven.config")
                .matches("\\d+\\.\\d+\\.\\d+(-rc\\.\\d+)?");
    }

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = { "asr-service", "asr-admin-portal", "asr-participant-portal" })
    @DisplayName("every BDI Maven dependency uses the version of the BDI library it comes from")
    void bdiDependencies_useTheirLibrarysVersion(String module) throws IOException {
        Map<String, String> versions = bdiDependencyVersions(Files.readString(REPOSITORY_ROOT.resolve(module)
                .resolve("pom.xml")));

        assertThat(versions).as("org.bdinetwork dependencies of " + module).isNotEmpty();
        assertThat(versions).as("their versions").allSatisfy((artifact, version) -> assertThat(version).as(artifact)
                .isEqualTo(expectedVersion(artifact)));
    }

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = { "asr-admin-portal/src/main/webui", "asr-participant-portal/src/main/webui",
            "keycloak-theme" })
    @DisplayName("every BDI portal package is at bdi-core.version")
    void bdiPackages_areAtTheBdiCoreVersion(String packageDirectory) throws IOException {
        String bdiCoreVersion = mavenConfigVersion(BDI_CORE_VERSION);
        JsonNode manifest = new ObjectMapper().readTree(REPOSITORY_ROOT.resolve(packageDirectory)
                .resolve("package.json").toFile());
        List<String> mismatches = new ArrayList<>();
        int packages = 0;
        for (String section : List.of("dependencies", "devDependencies")) {
            for (var entry : manifest.path(section).properties()) {
                if (entry.getKey().startsWith(BDI_PACKAGE_SCOPE)) {
                    packages++;
                    if (!entry.getValue().asText().equals(bdiCoreVersion)) {
                        mismatches.add(entry.getKey() + "@" + entry.getValue().asText());
                    }
                }
            }
        }

        assertThat(packages).as("BDI packages of " + packageDirectory).isPositive();
        assertThat(mismatches).as("BDI packages of " + packageDirectory + " not at " + bdiCoreVersion).isEmpty();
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

    @Test
    @DisplayName("a BDI Marketplace artifact takes bdi-marketplace.version, any other BDI artifact bdi-core.version")
    void expectedVersion_followsTheArtifactsLibrary() {
        assertThat(expectedVersion("bdi-marketplace-kvk")).isEqualTo("${bdi-marketplace.version}");
        assertThat(expectedVersion("bdi-portal-bff")).isEqualTo("${bdi-core.version}");
    }

    /// @return the property reference an `org.bdinetwork` artifact's version must be, by the BDI library it comes from
    private static String expectedVersion(String artifactId) {
        String property = artifactId.startsWith(BDI_MARKETPLACE_ARTIFACT_PREFIX) ? BDI_MARKETPLACE_VERSION
                : BDI_CORE_VERSION;
        return "${" + property + "}";
    }

    /// @return the one value `.mvn/maven.config` sets the property to; fails when it sets it never or more than once
    private static String mavenConfigVersion(String property) throws IOException {
        Matcher matcher = Pattern.compile("(?m)^-D" + Pattern.quote(property) + "=(\\S+)$")
                .matcher(Files.readString(REPOSITORY_ROOT.resolve(".mvn/maven.config")));
        List<String> values = new ArrayList<>();
        while (matcher.find()) {
            values.add(matcher.group(1));
        }
        assertThat(values).as("-D" + property + "=… in .mvn/maven.config").hasSize(1);
        return values.getFirst();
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
