package org.bdinetwork.asr.config;

import java.io.IOException;
import java.nio.file.Files;
import java.util.LinkedHashSet;
import java.util.regex.Pattern;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;

import static org.assertj.core.api.Assertions.assertThat;

/// Guards the deployable components and SBOM catalog against itself and against the build files it quotes. The
/// catalog's own `**Version**: SemVer X` line is the version every SBOM file name and the build command must carry, so a
/// sync to another release needs no edit here, while one stale file name turns a test red. The catalog's Keycloak and
/// PostgreSQL versions are checked against the root pom and the infrastructure default.
@EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
class SbomCatalogDocTest {

    private static final String CATALOG = "inlandbase/docs/arc42/07-deployment/asr-deployable-components-and-sbom.md";
    private static final int COMPONENT_SBOM_FILES = 12;
    private static final Pattern CATALOG_VERSION = Pattern.compile("\\*\\*Version\\*\\*:\\s*SemVer\\s+(\\S+)");
    /// Every SBOM file name, whatever its version looks like, so a non-numeric one cannot slip past the check.
    private static final Pattern SBOM_FILE = Pattern.compile("[^\\s`|/(]+\\.cdx\\.json");
    private static final Pattern POM_VERSION = Pattern.compile("<keycloak\\.version>([^<]+)</keycloak\\.version>");
    private static final Pattern POSTGRES_VERSION = Pattern
            .compile("(?s)variable\\s+\"postgres_version\"\\s*\\{.*?default\\s*=\\s*\"([^\"]+)\"");

    @Test
    @DisplayName("every SBOM file name and the build command in the catalog carry the catalog's own version")
    void sbomCatalogDoc_isConsistentWithItsOwnVersion() throws IOException {
        var doc = catalog();
        var versionMatcher = CATALOG_VERSION.matcher(doc);
        assertThat(versionMatcher.find()).as("catalog declares '**Version**: SemVer X'").isTrue();
        var version = versionMatcher.group(1);

        var fileNames = new LinkedHashSet<String>();
        var fileMatcher = SBOM_FILE.matcher(doc);
        while (fileMatcher.find()) {
            fileNames.add(fileMatcher.group());
            assertThat(fileMatcher.group())
                    .as("SBOM file name carries the catalog's version")
                    .endsWith("-" + version + ".cdx.json");
        }
        assertThat(fileNames)
                .as("component SBOM file names the catalog lists")
                .hasSizeGreaterThanOrEqualTo(COMPONENT_SBOM_FILES);
        assertThat(doc).contains("./scripts/generate-sbom.sh --version " + version + " --render");
    }

    @Test
    @DisplayName("the catalog's Keycloak entries match the pom's keycloak.version and name the image by digest")
    void sbomCatalogDoc_matchesThePomKeycloakVersion() throws IOException {
        var expectedVersion = pomKeycloakVersion();
        var majorMinor = expectedVersion.substring(0, expectedVersion.lastIndexOf('.')) + ".x";
        var doc = catalog();

        assertThat(doc)
                .contains("**Keycloak Container (deployed) SBOM**")
                .doesNotContain("**Keycloak Base Container SBOM**");
        assertThat(Pattern.compile("\\|\\s*Container Image\\s*\\|\\s*`bdi/keycloak@sha256:[0-9a-f]{64}`\\s*\\|")
                .matcher(doc).find())
                .as("catalog declares the deployed Keycloak image by digest")
                .isTrue();

        var runtimeMatcher = Pattern
                .compile(
                        "\\|\\s*IAM Core Runtime\\s*\\|\\s*Keycloak \\(Quarkus Distribution\\)\\s*\\|\\s*([^\\s|]+)\\s*\\|")
                .matcher(doc);
        assertThat(runtimeMatcher.find()).as("catalog declares Keycloak IAM Core Runtime version").isTrue();
        assertThat(runtimeMatcher.group(1)).isEqualTo(majorMinor);

        var masterMatcher = Pattern
                .compile("\\|\\s*\\*\\*Keycloak\\*\\*\\s*\\|\\s*([^\\s|]+)\\s*\\|")
                .matcher(doc);
        assertThat(masterMatcher.find()).as("catalog declares Keycloak in master summary table").isTrue();
        assertThat(masterMatcher.group(1)).isEqualTo(majorMinor);
    }

    @Test
    @DisplayName("the SBOM catalog's PostgreSQL versions match the infrastructure default")
    void sbomCatalogDoc_matchesTheInfrastructurePostgresVersion() throws IOException {
        var doc = catalog();

        var runtimeMatcher = Pattern.compile("\\*\\*Runtimes & Packages\\*\\*:\\s*PostgreSQL\\s+(\\d+)\\.x\\b")
                .matcher(doc);
        assertThat(runtimeMatcher.find()).as("catalog declares managed PostgreSQL runtime version").isTrue();
        assertThat(runtimeMatcher.group(1)).isEqualTo(infraPostgresVersion());
        assertThat(doc).doesNotContain("postgres-database-container");

        var masterMatcher = Pattern.compile("\\|\\s*\\*\\*PostgreSQL\\*\\*\\s*\\|\\s*(\\d+)\\.x\\s*\\|").matcher(doc);
        assertThat(masterMatcher.find()).as("catalog declares PostgreSQL in master summary table").isTrue();
        assertThat(masterMatcher.group(1)).isEqualTo(infraPostgresVersion());
    }

    private static String catalog() throws IOException {
        return Files.readString(ModuleFiles.at("..").resolve(CATALOG));
    }

    private static String pomKeycloakVersion() throws IOException {
        var matcher = POM_VERSION.matcher(Files.readString(ModuleFiles.at("../pom.xml")));
        assertThat(matcher.find()).as("root pom.xml declares <keycloak.version>").isTrue();
        return matcher.group(1).trim();
    }

    private static String infraPostgresVersion() throws IOException {
        var matcher = POSTGRES_VERSION.matcher(Files.readString(
                ModuleFiles.at("../infrastructure/azure-bootstrap/modules/spoke/variables.tf")));
        assertThat(matcher.find()).as("infrastructure declares a default postgres_version").isTrue();
        return matcher.group(1).trim();
    }
}
