package org.bdinetwork.asr.docs;

import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.jar.JarFile;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins the marketplace plugin artifact boundaries and verifies retired marketplace code is not left in the assembly.
class MarketplacePluginArtifactBoundaryTest {

    private static final Path ASSEMBLY_MARKETPLACE_SOURCES = ModuleFiles
            .at("src/main/java/org/bdinetwork/marketplace/asr");
    private static final List<PluginType> PLUGIN_TYPES = List.of(
            new PluginType("bdi-marketplace-kvk", "org.bdinetwork.marketplace.asr.onboarding.kvk.NlKvkEnricher"),
            new PluginType("bdi-marketplace-kbo", "org.bdinetwork.marketplace.asr.onboarding.kbo.BeKboEnricher"),
            new PluginType("bdi-marketplace-gleif", "org.bdinetwork.marketplace.asr.onboarding.gleif.GleifEnricher"),
            new PluginType("bdi-marketplace-vies", "org.bdinetwork.marketplace.asr.vies.ViesEnricher"),
            new PluginType("bdi-marketplace-eherkenning",
                    "org.bdinetwork.marketplace.asr.eherkenning.rest.EHerkenningResource"),
            new PluginType("bdi-marketplace-document",
                    "org.bdinetwork.marketplace.asr.document.rest.DocumentEvidenceResource"),
            new PluginType("bdi-marketplace-email", "org.bdinetwork.marketplace.asr.email.internal.SmtpEmailProvider"),
            new PluginType("bdi-marketplace-checks",
                    "org.bdinetwork.marketplace.asr.onboarding.DefaultOnboardingEvaluator"));

    @Test
    void pluginTypes_areOwnedByIndexedMarketplaceArtifacts()
            throws IOException, URISyntaxException, ClassNotFoundException {
        for (PluginType pluginType : PLUGIN_TYPES) {
            Class<?> type = Class.forName(pluginType.className(), false,
                    Thread.currentThread().getContextClassLoader());
            Path artifactLocation = Path.of(type.getProtectionDomain().getCodeSource().getLocation().toURI());

            assertThat(artifactLocation.toString()).as("%s code source", pluginType.className())
                    .contains(pluginType.artifactId());
            if (Files.isDirectory(artifactLocation)) {
                assertThat(artifactLocation.resolve("META-INF/jandex.idx"))
                        .as("%s Jandex index", pluginType.className()).isRegularFile();
            } else {
                try (JarFile artifact = new JarFile(artifactLocation.toFile())) {
                    assertThat(artifact.getEntry("META-INF/jandex.idx"))
                            .as("%s Jandex index", pluginType.className()).isNotNull();
                }
            }
        }
    }

    @Test
    void mappedPluginSources_areNotOwnedByTheCtnAssembly() {
        for (String packagePath : List.of(
                "checks",
                "document",
                "eherkenning",
                "email",
                "vies")) {
            assertThat(ASSEMBLY_MARKETPLACE_SOURCES.resolve(packagePath))
                    .as("mapped marketplace source %s", packagePath).doesNotExist();
        }
        for (String sourcePath : List.of(
                "onboarding/BeEuidEnricher.java",
                "onboarding/BeVatEnricher.java",
                "onboarding/DefaultOnboardingEvaluator.java",
                "onboarding/NlEuidEnricher.java",
                "onboarding/RegisterExtractArchival.java",
                "onboarding/package-info.java",
                "onboarding/kvk",
                "onboarding/kbo",
                "onboarding/gleif")) {
            assertThat(ASSEMBLY_MARKETPLACE_SOURCES.resolve(sourcePath))
                    .as("mapped marketplace source %s", sourcePath).doesNotExist();
        }
        assertThat(ASSEMBLY_MARKETPLACE_SOURCES.resolve("ExampleMarketplaceAssociationProvider.java"))
                .as("the retired example association provider").doesNotExist();
    }

    private record PluginType(String artifactId, String className) {
    }
}
