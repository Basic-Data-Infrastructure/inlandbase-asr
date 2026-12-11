package org.bdinetwork.asradminportal;

import java.nio.file.Path;

import org.bdinetwork.portal.bff.ApiProxyResource;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Both portals consume the same Jandex-indexed BFF library; this guards against reintroducing a portal-local copy.
class SharedBffSourcesTest {

    private static final Path PORTAL_SOURCES = Path.of("src/main/java/org/bdinetwork/portal/bff");

    @Test
    void sharedClasses_comeFromTheBffArtifact() {
        var source = ApiProxyResource.class.getProtectionDomain().getCodeSource().getLocation().toExternalForm();

        assertThat(source).contains("bdi-portal-bff");
        assertThat(PORTAL_SOURCES).doesNotExist();
    }
}
