package org.bdinetwork.asr.testsupport;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class LiquibaseTestResourcesTest {

    @Test
    void stagesTheLibraryChangelogsFromTheTestClasspath() throws Exception {
        try (var resources = LiquibaseTestResources.create()) {
            var root = resources.root();
            assertThat(root.resolve("db/changelog/bdi-core/bdi-core-master.yaml")).isRegularFile();
            assertThat(root.resolve("db/changelog/bdi-core/002-document-storage-tables.yaml")).isRegularFile();
            assertThat(root.resolve("db/changelog/marketplace/eherkenning-master.yaml")).isRegularFile();
            assertThat(root.resolve("db/changelog/changelog-master.yaml")).isRegularFile();
        }
    }
}
