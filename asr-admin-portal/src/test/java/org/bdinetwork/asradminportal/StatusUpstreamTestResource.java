package org.bdinetwork.asradminportal;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import io.quarkus.test.common.QuarkusTestResourceLifecycleManager;

/// A throwaway JDK [HttpServer] standing in for asr-service that answers with the status named by the last segment of
/// the request path (`/v1/status/401` answers 401), so the relay's per-status behaviour can be observed. It also knows
/// one real route, `GET /v1/background-tasks`, answering 200 with [#TASKS], so a relayed list proves the request reached
/// exactly that path upstream.
public class StatusUpstreamTestResource implements QuarkusTestResourceLifecycleManager {

    /// The caller's task list as asr-service would send it.
    static final String TASKS = """
            [{"id":"22222222-2222-2222-2222-222222222222","kind":"BULK_IMPORT","label":"rows.xlsx","total":3,\
            "startedAt":"2026-10-26T10:00:00Z","state":"RUNNING"}]""";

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
            exchange.getRequestBody().readAllBytes();
            if ("GET".equals(exchange.getRequestMethod()) && "/v1/background-tasks".equals(path)) {
                byte[] body = TASKS.getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().add("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, body.length);
                exchange.getResponseBody().write(body);
                return;
            }
            var status = Integer.parseInt(path.substring(path.lastIndexOf('/') + 1));
            exchange.sendResponseHeaders(status, -1);
        }
    }
}
