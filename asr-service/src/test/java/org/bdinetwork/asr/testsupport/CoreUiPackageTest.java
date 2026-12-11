package org.bdinetwork.asr.testsupport;

import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class CoreUiPackageTest {

    @Test
    void aMissingPackageFailsWithTheInstallInstruction(@TempDir Path webui) {
        assertThatThrownBy(() -> CoreUiPackage.installedAt(webui)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("run npm ci in asr-admin-portal/src/main/webui first");
    }

    @Test
    void anInstalledPackageIsFound(@TempDir Path webui) throws Exception {
        Path installed = Files.createDirectories(webui.resolve("node_modules/@basic-data-infrastructure/core-ui"));

        assertThat(CoreUiPackage.installedAt(webui)).isEqualTo(installed);
    }
}
