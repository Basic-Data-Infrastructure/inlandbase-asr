package org.bdinetwork.asr.docs;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/// How this package drives a `git` subprocess: the one home of the rule that its output is drained off-thread.
///
/// Both drivers here — the doc-link check's own [TrackedFiles] and the tests' [FixtureRepository] — bound their wait on
/// a timeout, and a timeout bounds nothing unless `waitFor` is reached while the process is still alive. Reading a
/// stream to EOF first inverts that: a `git` that emits nothing and never exits blocks in the read instead, for as long
/// as the build is allowed to run.
final class Subprocess {

    private Subprocess() {
    }

    /// `stream` read to EOF on a virtual thread of its own, so the caller reaches its wait immediately.
    ///
    /// The thread is what keeps a chatty process moving too: a pipe holds only a page or two, so a process whose output
    /// exceeds that blocks until somebody reads it.
    static CompletableFuture<byte[]> drained(InputStream stream) {
        return CompletableFuture.supplyAsync(() -> {
            try (stream) {
                return stream.readAllBytes();
            } catch (IOException e) {
                throw new UncheckedIOException("Cannot read subprocess output", e);
            }
        }, runnable -> Thread.ofVirtual().start(runnable));
    }

    /// A finished drain's content, as text.
    ///
    /// Bounded too: the process has exited by the time a caller asks, so EOF is imminent, but a grandchild still holding
    /// the pipe open must not turn a bounded wait back into an unbounded one.
    ///
    /// @throws IllegalStateException if the drain fails, or does not finish within `timeout`
    static String text(CompletableFuture<byte[]> drain, Duration timeout, List<String> command)
            throws InterruptedException {
        try {
            return new String(drain.get(timeout.toMillis(), TimeUnit.MILLISECONDS), StandardCharsets.UTF_8);
        } catch (ExecutionException | TimeoutException e) {
            throw new IllegalStateException("Cannot read the output of " + command, e);
        }
    }
}
