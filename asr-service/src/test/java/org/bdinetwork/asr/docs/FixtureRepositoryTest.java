package org.bdinetwork.asr.docs;

import java.nio.file.Path;
import java.time.Duration;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

import static org.assertj.core.api.Assertions.assertThatNoException;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Pins how [FixtureRepository] drives `git`: a command that never finishes fails inside the timeout, and one that
/// fails still reports what it printed.
///
/// @implNote The invocation is stood in with an ordinary shell command, because both subprocess cases are about how the
///           process is driven rather than about git: no real git can be made to hang on demand, and filling a pipe
///           buffer is one line of `awk`.
class FixtureRepositoryTest {

    /// Long enough that a loaded machine is not mistaken for a hang, short enough that the test itself is cheap — the
    /// same trade-off the production timeout makes, at test scale.
    private static final Duration INJECTED_TIMEOUT = Duration.ofSeconds(2);

    /// Far more than the page or two a pipe holds, so the drain is what keeps the writer moving.
    private static final String CHATTY_GIT = "awk 'BEGIN { for (i = 0; i < 20000; i++)"
            + " print \"padding-\" i \"-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\" }'";

    @TempDir
    Path root;

    @Test
    @Timeout(60)
    @DisplayName("a git that emits nothing and never exits fails within the timeout, naming the command")
    void git_withAGitThatNeverExits_failsWithinTheTimeout() {
        ProcessBuilder wedged = new ProcessBuilder("/bin/sh", "-c", "sleep 300");

        assertThatThrownBy(() -> FixtureRepository.git(wedged, INJECTED_TIMEOUT, "fsck")).as("""
                Reading the output stream to EOF before waiting on the process makes the timeout unreachable: a git \
                that emits nothing and never exits — a stale index.lock, a credential prompt — then holds the build \
                for as long as the build is allowed to run, which is the failure a timeout exists to prevent.""")
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("[fsck]")
                .hasMessageContaining("did not finish in time");
    }

    @Test
    @Timeout(60)
    @DisplayName("output larger than the pipe buffer is drained without deadlocking")
    void git_withOutputLargerThanThePipeBuffer_completes() {
        ProcessBuilder chatty = new ProcessBuilder("/bin/sh", "-c", CHATTY_GIT).redirectErrorStream(true);

        assertThatNoException().as("""
                A pipe holds a page or two, so a process whose output exceeds it blocks until somebody reads it. \
                Bounding the wait must not reintroduce that deadlock the other way round.""")
                .isThrownBy(() -> FixtureRepository.git(chatty, Duration.ofSeconds(30), "status"));
    }

    @Test
    @Timeout(60)
    @DisplayName("a non-zero exit reports both the command and what git printed")
    void git_withANonZeroExit_reportsTheCommandAndTheOutput() {
        ProcessBuilder failing = new ProcessBuilder("/bin/sh", "-c", "echo boom >&2; exit 3").redirectErrorStream(true);

        assertThatThrownBy(() -> FixtureRepository.git(failing, INJECTED_TIMEOUT, "add", "--", "missing")).as("""
                Draining off-thread must not cost the diagnostics: a fixture that fails is read by a human who has \
                only this message to work from.""")
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("[add, --, missing]")
                .hasMessageContaining("failed: boom");
    }

    @Test
    @DisplayName("a real git that fails reports git's own complaint")
    void git_withARealFailingGit_reportsGitsOwnOutput() {
        FixtureRepository repository = FixtureRepository.initialisedAt(root);

        assertThatThrownBy(() -> repository.git("status", "--bogus")).as("""
                The stood-in invocations above say nothing about the arguments a real run builds, so one real git \
                keeps the seam honest.""")
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("[status, --bogus]")
                .hasMessageContaining("bogus");
    }
}
