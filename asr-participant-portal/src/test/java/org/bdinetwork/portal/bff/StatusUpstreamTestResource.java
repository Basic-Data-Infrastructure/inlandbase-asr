package org.bdinetwork.portal.bff;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.util.Map;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import io.quarkus.test.common.QuarkusTestResourceLifecycleManager;

/// A throwaway JDK [HttpServer] standing in for asr-service that answers with the status named by the last segment of
/// the request path (`/v1/status/401` answers 401), so the relay's per-status behaviour can be observed.
public class StatusUpstreamTestResource implements QuarkusTestResourceLifecycleManager {

    private HttpServer server;

    @Override
    public Map<String, String> start() {
        try {
            server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot bind the status upstream on a free localhost port", e);
        }
        server.createContext("/", StatusUpstreamTestResource::answer);
        server.start();
        return Map.of("asr-service.api.url", "http://localhost:" + server.getAddress().getPort());
    }

    @Override
    public void stop() {
        if (server != null) {
            server.stop(0);
        }
    }

    private static void answer(HttpExchange exchange) throws IOException {
        try (exchange) {
            var path = exchange.getRequestURI().getPath();
            var status = Integer.parseInt(path.substring(path.lastIndexOf('/') + 1));
            exchange.getRequestBody().readAllBytes();
            exchange.sendResponseHeaders(status, -1);
        }
    }
}
