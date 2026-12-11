package org.bdinetwork.asr.docs;

import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.jar.JarFile;

import org.bdinetwork.asr.audit.AuditRecorder;
import org.bdinetwork.asr.document.DocumentService;
import org.bdinetwork.asr.onboarding.OnboardingRoutes;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins the core runtime packaging boundary while retaining the existing backend behavior tests. That the library
/// source folders exist is the library's own concern and is not read from here.
class CoreRuntimeArtifactBoundaryTest {

    private static final List<Class<?>> CORE_RUNTIME_TYPES = List.of(
            AuditRecorder.class,
            DocumentService.class,
            OnboardingRoutes.class);
    private static final List<String> CORE_PACKAGES = List.of(
            "attribute",
            "audit",
            "backgroundtask",
            "common",
            "config",
            "document",
            "error",
            "governance",
            "me",
            "onboarding",
            "participant",
            "persistence",
            "system");

    @Test
    void runtimeTypes_areOwnedByTheIndexedCoreRuntimeArtifact() throws IOException, URISyntaxException {
        for (Class<?> runtimeType : CORE_RUNTIME_TYPES) {
            Path artifactLocation = Path.of(runtimeType.getProtectionDomain().getCodeSource().getLocation().toURI());

            assertThat(artifactLocation.toString()).as("%s code source", runtimeType.getName())
                    .contains("bdi-core-runtime");
            if (Files.isDirectory(artifactLocation)) {
                assertThat(artifactLocation.resolve("META-INF/jandex.idx")).as("%s Jandex index", runtimeType.getName())
                        .isRegularFile();
            } else {
                try (JarFile artifact = new JarFile(artifactLocation.toFile())) {
                    assertThat(artifact.getEntry("META-INF/jandex.idx")).as("%s Jandex index", runtimeType.getName())
                            .isNotNull();
                }
            }
        }
    }

    @Test
    void corePackages_areOwnedByTheRuntimeModuleNotTheCtnApplication() {
        Path ctnSources = ModuleFiles.at("src/main/java/org/bdinetwork/asr");
        for (String packageName : CORE_PACKAGES) {
            assertThat(ctnSources.resolve(packageName)).as("CTN application must not own core package %s", packageName)
                    .doesNotExist();
        }
    }
}
