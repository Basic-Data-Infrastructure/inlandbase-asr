package org.bdinetwork.asr.onboarding.keycloak;

import java.io.IOException;
import java.nio.file.Path;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static org.assertj.core.api.Assertions.assertThat;

/// Unit tests for the browser-e2e failure-artifact bookkeeper: the keep-on-failure / discard-on-success policy and the
/// per-test directory layout that keeps parallel runs from clobbering each other. Pure filesystem behaviour, no browser.
class E2EArtifactsTest {

    @Test
    void forTest_createsAnEmptyPerTestDirectoryUnderTheBase(@TempDir Path base) {
        var artifacts = E2EArtifacts.forTest(base, "someTest");

        assertThat(artifacts.dir()).isDirectory().isEmptyDirectory();
        assertThat(artifacts.dir().getParent()).isEqualTo(base);
    }

    @Test
    void forTest_namesTheDirectoryPerTestSoConcurrentRunsDoNotClobber(@TempDir Path base) {
        var one = E2EArtifacts.forTest(base, "testOne");
        var other = E2EArtifacts.forTest(base, "testTwo");

        assertThat(one.dir()).isNotEqualTo(other.dir());
    }

    @Test
    void writeConsoleLog_writesTheLinesToConsoleLog(@TempDir Path base) throws IOException {
        var artifacts = E2EArtifacts.forTest(base, "someTest");

        artifacts.writeConsoleLog(List.of("[console] hello", "[pageerror] boom"));

        assertThat(artifacts.dir().resolve("console.log")).content().isEqualTo("[console] hello\n[pageerror] boom\n");
    }

    @Test
    void discardIfSucceeded_true_removesTheDirectoryAndItsContents(@TempDir Path base) {
        var artifacts = E2EArtifacts.forTest(base, "greenRun");
        artifacts.writeConsoleLog(List.of("noise"));

        artifacts.discardIfSucceeded(true);

        assertThat(artifacts.dir()).doesNotExist();
    }

    @Test
    void discardIfSucceeded_false_retainsTheArtifactsForUpload(@TempDir Path base) {
        var artifacts = E2EArtifacts.forTest(base, "redRun");
        artifacts.writeConsoleLog(List.of("diagnostic"));

        artifacts.discardIfSucceeded(false);

        assertThat(artifacts.dir()).isDirectory();
        assertThat(artifacts.dir().resolve("console.log")).exists();
    }
}
