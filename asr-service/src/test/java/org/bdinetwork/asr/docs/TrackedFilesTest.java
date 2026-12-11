package org.bdinetwork.asr.docs;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Pins the two ways [TrackedFiles] could hand the doc-link check a green it never measured: a `git` that never
/// finishes, and a file set that arrives empty.
///
/// @implNote The `git` invocation is stood in with an ordinary shell command for the subprocess cases, because both are
///           about how the subprocess is driven rather than about git: no real git can be made to hang on demand, and
///           filling a pipe buffer is one line of `awk`. The empty cases use a real disposable repository, because
///           whether a staged deletion is still an index entry is git's behaviour and not ours to fake.
class TrackedFilesTest {

    /// Long enough that a loaded machine is not mistaken for a hang, short enough that the test itself is cheap — the
    /// same trade-off the production timeout makes, at test scale.
    private static final Duration INJECTED_TIMEOUT = Duration.ofSeconds(2);

    /// Far more than the page or two a pipe holds, so the drain is what keeps the writer moving.
    private static final String CHATTY_GIT = "awk 'BEGIN { for (i = 0; i < 20000; i++)"
            + " printf \"padding-%d-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\\n\", i; print \"AGENTS.md\" }'"
            + " | tr '\\n' '\\000'";

    @TempDir
    Path root;

    @Test
    @Timeout(60)
    @DisplayName("a git that emits nothing and never exits fails the build within the timeout")
    void under_withAGitThatNeverExits_failsWithinTheTimeout() {
        ProcessBuilder wedged = new ProcessBuilder("/bin/sh", "-c", "sleep 300");

        assertThatThrownBy(() -> TrackedFiles.under(root, wedged, INJECTED_TIMEOUT)).as("""
                Reading either output stream to EOF before waiting on the process makes the timeout unreachable: a git \
                that emits nothing and never exits then holds the build for as long as the build is allowed to run, \
                which is the failure a timeout exists to prevent.""")
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("did not finish within " + INJECTED_TIMEOUT.toSeconds() + "s");
    }

    @Test
    @Timeout(60)
    @DisplayName("output larger than the pipe buffer is drained without deadlocking")
    void under_withOutputLargerThanThePipeBuffer_returnsTheTrackedFile() throws IOException {
        Files.writeString(root.resolve("AGENTS.md"), "# fixture\n");
        ProcessBuilder chatty = new ProcessBuilder("/bin/sh", "-c", CHATTY_GIT);

        assertThat(TrackedFiles.under(root, chatty, Duration.ofSeconds(30))).as("""
                A pipe holds a page or two, so a process whose output exceeds it blocks until somebody reads it. \
                Bounding the wait must not reintroduce that deadlock the other way round.""")
                .containsExactly(root.resolve("AGENTS.md"));
    }

    @Test
    @DisplayName("an ls-files result the regular-file filter empties fails as loudly as an empty one")
    void under_whereEveryEntryIsDroppedByTheFilter_failsLoudly() throws IOException {
        FixtureRepository repository = FixtureRepository.initialisedAt(root);
        repository.write("bdi-core/docs/agents/doc-link-check.md", "# fixture\n");
        Files.delete(root.resolve("bdi-core/docs/agents/doc-link-check.md"));

        assertThatThrownBy(() -> TrackedFiles.under(root)).as("""
                A staged deletion is still an index entry, so git reports it and the regular-file filter drops it. \
                Guarding the raw ls-files output only leaves the scan running over nothing, and a scan over nothing \
                finds no broken reference and passes.""")
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("nothing to check")
                .hasMessageContaining("none is a regular file");
    }

    @Test
    @DisplayName("an empty ls-files result names that git reported nothing")
    void under_whereGitReportsNothing_failsLoudly() {
        FixtureRepository.initialisedAt(root);

        assertThatThrownBy(() -> TrackedFiles.under(root)).as("""
                The two empty results have different causes — an unpopulated index, and a filter that dropped every \
                entry — so the message a human reads must say which one happened.""")
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("no tracked files");
    }

    @Test
    @DisplayName("the tracked regular files come back as absolute paths in path order")
    void under_returnsTheTrackedFilesInPathOrder() {
        FixtureRepository repository = FixtureRepository.initialisedAt(root);
        Path agents = repository.write("AGENTS.md", "# fixture\n");
        Path decision = repository.write("docs/arc42/09-decisions/00023-test-strategy.md", "# fixture\n");
        repository.writeUntracked("scratch.md", "# not repository content\n");

        assertThat(TrackedFiles.under(root)).containsExactly(agents, decision);
    }

}
