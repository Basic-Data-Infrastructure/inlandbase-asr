package org.bdinetwork.asr.docs;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/// The tracked contents of one repository, as git itself reports them.
///
/// Git's index — not a filesystem walk — is what defines repository content. A walk also sees whatever happens to sit in
/// the working tree: an agent's scratch notes, a downloaded sample, a git-ignored generated file. Any of those can carry
/// a stale document reference, and a gate that reports one tells a developer to repair a file the repository does not
/// contain, while a second checkout of the same commit stays green.
final class TrackedFiles {

    /// Generous enough that a slow filesystem is never mistaken for a hang, short enough that a wedged `git` fails the
    /// build instead of holding it.
    private static final Duration TIMEOUT = Duration.ofSeconds(30);

    private TrackedFiles() {
    }

    /// Every tracked file under `repositoryRoot` that the working tree holds, as absolute paths in path order.
    ///
    /// An entry git reports but the working tree does not hold as a regular file is dropped: a staged deletion, and a
    /// submodule, whose gitlink entry names a directory another repository owns.
    ///
    /// @throws IllegalStateException if git cannot report the contents, or if no regular file survives — a scan over no
    ///                               files finds no broken reference and passes, which is the one failure this check
    ///                               must never have
    static List<Path> under(Path repositoryRoot) {
        return under(repositoryRoot, listTrackedPathsIn(repositoryRoot), TIMEOUT);
    }

    /// As [#under(Path)], with the `git` invocation and its timeout stood in.
    ///
    /// @implNote The seam exists for [TrackedFilesTest]: neither the timeout nor the concurrent drain can be provoked
    ///           with a real `git`, and an unbounded read is exactly the regression this seam pins.
    static List<Path> under(Path repositoryRoot, ProcessBuilder gitCommand, Duration timeout) {
        List<String> reported = runListingTrackedPaths(repositoryRoot, gitCommand, timeout);
        if (reported.isEmpty()) {
            throw new IllegalStateException(nothingToCheck(repositoryRoot, "git reports no tracked files"));
        }
        List<Path> files = reported.stream().map(repositoryRoot::resolve).filter(Files::isRegularFile)
                .sorted(Comparator.comparing(Path::toString)).toList();
        if (files.isEmpty()) {
            // The filter is on the far side of the first guard, so this is a second empty result with its own cause:
            // every entry git named — a staged deletion, a gitlink — is something the working tree does not hold.
            throw new IllegalStateException(nothingToCheck(repositoryRoot, "git reports " + reported.size()
                    + " tracked entries but none is a regular file this working tree holds"));
        }
        return files;
    }

    /// Why an empty file set is a failure rather than a green, with `cause` naming which empty result happened.
    private static String nothingToCheck(Path repositoryRoot, String cause) {
        return cause + " under " + repositoryRoot + ", so there is nothing to check. A scan over an empty file set"
                + " passes by finding nothing; refusing to report that as a green.";
    }

    private static ProcessBuilder listTrackedPathsIn(Path repositoryRoot) {
        // Reported relative to `repositoryRoot` and confined to it, which is what makes a root below the repository
        // top level behave: the scan of a subdirectory sees that subdirectory. `-z` keeps a filename containing a
        // newline from splitting into two entries.
        return new ProcessBuilder("git", "-C", repositoryRoot.toString(), "ls-files", "-z");
    }

    private static List<String> runListingTrackedPaths(Path repositoryRoot, ProcessBuilder git, Duration timeout) {
        try {
            Process process = git.start();
            // Both streams are drained on threads of their own, so `waitFor` below is reached while the process is
            // still running — see Subprocess, which is where that rule and its reason live for this package.
            CompletableFuture<byte[]> output = Subprocess.drained(process.getInputStream());
            CompletableFuture<byte[]> errors = Subprocess.drained(process.getErrorStream());
            if (!process.waitFor(timeout.toMillis(), TimeUnit.MILLISECONDS)) {
                process.destroyForcibly();
                throw new IllegalStateException("git ls-files in " + repositoryRoot + " did not finish within "
                        + timeout.toSeconds() + "s and was killed, rather than holding the build");
            }
            if (process.exitValue() != 0) {
                throw new IllegalStateException("git ls-files in " + repositoryRoot + " failed with exit code "
                        + process.exitValue() + ": " + Subprocess.text(errors, timeout, git.command()).strip());
            }
            return Arrays.stream(Subprocess.text(output, timeout, git.command()).split("\0"))
                    .filter(path -> !path.isEmpty()).toList();
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot run git ls-files in " + repositoryRoot, e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted while listing tracked files in " + repositoryRoot, e);
        }
    }
}
