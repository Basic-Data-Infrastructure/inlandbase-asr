package org.bdinetwork.asr.docs;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The CTN side of the packaged frontend seam: both CTN portals consume `@basic-data-infrastructure/core-ui` through
/// the package. The package contract and the no-CTN-content checks run in
/// bdi-core-runtime (`CoreUiPackageContractTest`).
class CoreUiPackageBoundaryTest {

    private static final Path REPOSITORY_ROOT = ModuleFiles.at("..");

    @Test
    void bothPortals_resolveCoreUiThroughThePackage() throws IOException {
        for (String portal : List.of("asr-admin-portal", "asr-participant-portal")) {
            Path webui = REPOSITORY_ROOT.resolve(portal).resolve("src/main/webui");
            String packageJson = Files.readString(webui.resolve("package.json"));
            String viteConfig = Files.readString(webui.resolve("vite.config.ts"));
            String tsConfig = Files.readString(webui.resolve("tsconfig.app.json"));
            String stylesheet = Files.readString(webui.resolve("src/assets/main.css"));

            assertThat(packageJson).as("%s dependency", portal)
                    .containsPattern("\"@basic-data-infrastructure/core-ui\"\\s*:\\s*\"[^\"]+\"");
            assertThat(viteConfig).as("%s Vite fallback", portal)
                    .contains("node_modules/@basic-data-infrastructure/core-ui/src");
            assertThat(tsConfig).as("%s TypeScript fallback", portal)
                    .contains("./node_modules/@basic-data-infrastructure/core-ui/src/*");
            assertThat(stylesheet).as("%s token package import", portal)
                    .contains("@import '@basic-data-infrastructure/core-ui/theme/tokens.css';");
        }
    }
}
