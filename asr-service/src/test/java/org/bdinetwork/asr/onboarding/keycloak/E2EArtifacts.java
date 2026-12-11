package org.bdinetwork.asr.onboarding.keycloak;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/// Bookkeeper for the failure artifacts (Playwright trace, video, console log, screenshot, page HTML) of one
/// browser-e2e run, so a CI failure can be diagnosed after the fact (issue #172). Owns a per-test directory under a
/// shared base so concurrent runs never clobber each other, and enforces the retain-on-failure / discard-on-success
/// policy: a green run leaves nothing behind, a red run keeps everything for the CI artifact upload.
final class E2EArtifacts {

    private final Path dir;

    private E2EArtifacts(Path dir) {
        this.dir = dir;
    }

    /// Creates (and returns a handle to) an empty artifact directory `base/testName` for one browser-e2e run.
    static E2EArtifacts forTest(Path base, String testName) {
        var dir = base.resolve(testName);
        try {
            Files.createDirectories(dir);
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot create the browser-e2e artifact directory " + dir, e);
        }
        return new E2EArtifacts(dir);
    }

    /// The directory this run's artifacts live in.
    Path dir() {
        return dir;
    }

    /// Writes the captured browser console + page-error lines to `console.log`, one per line, so a CI failure can be
    /// diagnosed without a live browser.
    void writeConsoleLog(List<String> lines) {
        var log = dir.resolve("console.log");
        try {
            Files.writeString(log, lines.stream().collect(Collectors.joining("\n", "", "\n")));
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot write the browser-e2e console log " + log, e);
        }
    }

    /// Applies the retain-on-failure / discard-on-success policy: a green run deletes its directory so nothing is left
    /// to upload, a red run keeps everything (trace, video, console log, screenshot, page HTML) for the CI
    /// artifact step.
    void discardIfSucceeded(boolean succeeded) {
        if (!succeeded) {
            return;
        }
        try (Stream<Path> tree = Files.walk(dir)) {
            // Delete depth-first (children before parents) so the directory itself is removed last.
            tree.sorted(Comparator.reverseOrder()).forEach(this::deleteQuietly);
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot discard the browser-e2e artifact directory " + dir, e);
        }
    }

    private void deleteQuietly(Path path) {
        try {
            Files.deleteIfExists(path);
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot delete browser-e2e artifact " + path, e);
        }
    }
}
