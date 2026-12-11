package org.bdinetwork.portal.bff;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import io.quarkus.test.common.QuarkusTestResourceLifecycleManager;

/// A throwaway JDK [HttpServer] standing in for asr-service, so the BFF proxy tests can observe what the proxy actually
/// sent upstream. It overrides `asr-service.api.url` to point at itself (replacing the `%test` port-1 dead target) and,
/// for every request, echoes back the received method, the (stripped) path and whether an `Authorization` header was
/// present — as the response body AND the `X-Recorded-Authorization` header.
///
/// Echoing rather than stashing in a static field sidesteps the Quarkus test-resource classloader split (a resource runs
/// in the runtime classloader, the test in the augmentation one): the assertion reads the relayed response the
/// SPA/`ApiProxyResource` would see, which is exactly the seam under test — the anonymous proxy must relay token-free.
public class RecordingUpstreamTestResource implements QuarkusTestResourceLifecycleManager {

    /// Marker in the echoed body/header when the upstream saw no `Authorization` header.
    public static final String NO_AUTHORIZATION = "NONE";

    private HttpServer server;

    @Override
    public Map<String, String> start() {
        try {
            server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot bind the recording upstream on a free localhost port", e);
        }
        server.createContext("/", RecordingUpstreamTestResource::echo);
        server.start();
        var boundPort = server.getAddress().getPort();
        // Point the BFF proxy target at this stub instead of the %test dead port.
        return Map.of("asr-service.api.url", "http://localhost:" + boundPort);
    }

    @Override
    public void stop() {
        if (server != null) {
            server.stop(0);
        }
    }

    private static void echo(HttpExchange exchange) throws IOException {
        try (exchange) {
            var authorization = exchange.getRequestHeaders().getFirst("Authorization");
            var recorded = authorization == null ? NO_AUTHORIZATION : authorization;
            var requestBody = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            var body = ("method=" + exchange.getRequestMethod()
                    + " path=" + exchange.getRequestURI().getPath()
                    + " authorization=" + recorded
                    + " body=" + requestBody).getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "text/plain; charset=utf-8");
            exchange.getResponseHeaders().add("X-Recorded-Authorization", recorded);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
        }
    }
}
