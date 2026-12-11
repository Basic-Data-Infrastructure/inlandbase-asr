package org.bdinetwork.asradminportal;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import io.quarkus.test.common.QuarkusTestResourceLifecycleManager;

/// A throwaway JDK [HttpServer] standing in for an asr-service that is up but slower than the relay will wait: it
/// answers only after [#ANSWER_DELAY_MILLIS], while the relay timeout is shortened to one second for the test.
public class SlowUpstreamTestResource implements QuarkusTestResourceLifecycleManager {

    private static final long ANSWER_DELAY_MILLIS = 4_000;

    private HttpServer server;
    private ExecutorService executor;

    @Override
    public Map<String, String> start() {
        try {
            server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot bind the slow upstream on a free localhost port", e);
        }
        executor = Executors.newVirtualThreadPerTaskExecutor();
        server.setExecutor(executor);
        server.createContext("/", SlowUpstreamTestResource::answerLate);
        server.start();
        return Map.of(
                "asr-service.api.url", "http://localhost:" + server.getAddress().getPort(),
                "asr-service.api.request-timeout", "1s");
    }

    @Override
    public void stop() {
        if (server != null) {
            server.stop(0);
        }
        if (executor != null) {
            executor.shutdownNow();
        }
    }

    private static void answerLate(HttpExchange exchange) throws IOException {
        try (exchange) {
            exchange.getRequestBody().readAllBytes();
            Thread.sleep(ANSWER_DELAY_MILLIS);
            exchange.sendResponseHeaders(204, -1);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
