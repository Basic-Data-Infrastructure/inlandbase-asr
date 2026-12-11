package org.bdinetwork.asr.docs;

import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.jar.JarFile;

import org.bdinetwork.asr.attribute.EvidenceVerificationProvider;
import org.bdinetwork.asr.common.AssociationProvider;
import org.bdinetwork.asr.onboarding.FieldOption;
import org.bdinetwork.asr.onboarding.OnboardingProvider;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins the dependency-closed core SPI packaging boundary without requiring a second backend implementation.
class CoreSpiArtifactBoundaryTest {

    private static final List<Class<?>> CORE_SPI_TYPES = List.of(
            AssociationProvider.class,
            EvidenceVerificationProvider.class,
            OnboardingProvider.class,
            FieldOption.class);

    @Test
    void selectedContracts_areOwnedByTheIndexedCoreSpiArtifact() throws IOException, URISyntaxException {
        for (Class<?> spiType : CORE_SPI_TYPES) {
            Path artifactLocation = Path.of(spiType.getProtectionDomain().getCodeSource().getLocation().toURI());

            assertThat(artifactLocation.toString()).as("%s code source", spiType.getName()).contains("bdi-core-spi");
            if (Files.isDirectory(artifactLocation)) {
                assertThat(artifactLocation.resolve("META-INF/jandex.idx")).as("%s Jandex index", spiType.getName())
                        .isRegularFile();
            } else {
                try (JarFile artifact = new JarFile(artifactLocation.toFile())) {
                    assertThat(artifact.getEntry("META-INF/jandex.idx")).as("%s Jandex index", spiType.getName())
                            .isNotNull();
                }
            }
        }
    }

    @Test
    void selectedContracts_areNotOwnedByTheCtnApplicationSourceTree() {
        for (String sourcePath : List.of(
                "org/bdinetwork/asr/common/AssociationProvider.java",
                "org/bdinetwork/asr/attribute/EvidenceVerificationProvider.java",
                "org/bdinetwork/asr/onboarding/OnboardingProvider.java",
                "org/bdinetwork/asr/onboarding/FieldOption.java")) {
            assertThat(ModuleFiles.at("src/main/java").resolve(sourcePath))
                    .as("CTN application must not own %s", sourcePath).doesNotExist();
        }
    }
}
