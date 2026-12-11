package org.bdinetwork.asr.docs;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/// A disposable git repository holding a fixture tree, for the tests of the doc-reference check.
///
/// The check reads the repository's tracked contents, so a fixture that only writes files proves nothing: whether a file
/// is tracked is the property under test. Every `git` invocation names this directory with `-C` and nothing else —
/// `GIT_DIR` and `GIT_WORK_TREE` override every path a command names, so setting either could reach the shared checkout
/// the test runs inside.
final class FixtureRepository {

    /// Generous enough that a loaded machine is never mistaken for a hang, short enough that a wedged `git` — a stale
    /// `index.lock`, a credential prompt on a terminal nobody is watching — fails the test instead of holding the build.
    private static final Duration TIMEOUT = Duration.ofSeconds(30);

    private final Path root;

    private FixtureRepository(Path root) {
        this.root = root;
    }

    /// A fresh, empty repository at `root`, which must already exist.
    static FixtureRepository initialisedAt(Path root) {
        FixtureRepository repository = new FixtureRepository(root);
        repository.git("init", "-q");
        return repository;
    }

    Path root() {
        return root;
    }

    /// Writes repository content: the file, tracked in this repository's index.
    Path write(String relativePath, String content) {
        Path file = writeUntracked(relativePath, content);
        git("add", "-f", "--", relativePath);
        return file;
    }

    /// Writes a file and leaves it out of the index — a scratch file, or one a fixture `.gitignore` covers.
    Path writeUntracked(String relativePath, String content) {
        Path file = root.resolve(relativePath);
        try {
            Files.createDirectories(file.getParent());
            Files.writeString(file, content);
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot write fixture file " + file, e);
        }
        return file;
    }

    void git(String... arguments) {
        git(gitIn(root, arguments), TIMEOUT, arguments);
    }

    /// As [#git(String...)], with the invocation and its timeout stood in.
    ///
    /// @implNote The seam exists for [FixtureRepositoryTest]: no real `git` can be made to hang on demand, and an
    ///           unbounded read before the wait is exactly the regression this seam pins.
    static void git(ProcessBuilder command, Duration timeout, String... arguments) {
        try {
            Process process = command.start();
            // Drained on a thread of its own, so `waitFor` below is reached while the process is still running. Reading
            // the stream to EOF first would bound nothing: a git that emits nothing and never exits blocks in that read
            // forever, and waitFor would only ever see a process that had already finished.
            CompletableFuture<byte[]> output = Subprocess.drained(process.getInputStream());
            if (!process.waitFor(timeout.toMillis(), TimeUnit.MILLISECONDS)) {
                process.destroyForcibly();
                throw new IllegalStateException("Fixture git " + List.of(arguments) + " did not finish in time ("
                        + timeout.toSeconds() + "s) and was killed, rather than holding the build");
            }
            if (process.exitValue() != 0) {
                throw new IllegalStateException("Fixture git " + List.of(arguments) + " failed: "
                        + Subprocess.text(output, timeout, command.command()).strip());
            }
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot run fixture git " + List.of(arguments), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted running fixture git " + List.of(arguments), e);
        }
    }

    /// `git` run against `root` and nothing else, with its diagnostics merged into the one stream a failure reports.
    private static ProcessBuilder gitIn(Path root, String... arguments) {
        List<String> command = new ArrayList<>(List.of("git", "-C", root.toString()));
        command.addAll(List.of(arguments));
        return new ProcessBuilder(command).redirectErrorStream(true);
    }
}
