package org.bdinetwork.asrparticipantportal;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import io.quarkus.test.common.QuarkusTestResourceLifecycleManager;

/// A throwaway JDK [HttpServer] standing in for asr-service's unchanged
/// {@code POST /v1/onboarding-requests/{id}/eherkenning/token} endpoint, so the BFF step-up callback
/// ([LinkStepUpResource]) can be exercised without a real backend.
///
/// It returns a {@code StepUpResultResp}-shaped body keyed off the request id in the path — three sentinel ids map to
/// the three outcomes ([#MATCHED_ID]/[#MISMATCH_ID]/[#ABANDONED_ID]) — but ONLY when the forward actually carried the
/// token both ways: a {@code Bearer} Authorization header AND a {@code {"token":...}} body. If either is missing it
/// answers a deliberately-wrong abandoned body, so a test asserting the matched/mismatch outcome for its sentinel id is
/// simultaneously proving the token reached asr-service server-side (never merely to the browser).
public class RecordingStepUpUpstreamTestResource implements QuarkusTestResourceLifecycleManager {

    /// Sentinel request ids the stub maps to each outcome.
    public static final UUID MATCHED_ID = UUID.fromString("00000000-0000-0000-0000-0000000000a1");
    public static final UUID MISMATCH_ID = UUID.fromString("00000000-0000-0000-0000-0000000000b2");
    public static final UUID ABANDONED_ID = UUID.fromString("00000000-0000-0000-0000-0000000000c3");

    /// Sentinel ids for refused forwards: a 400 whose problem type is insufficient-assurance, a 400 whose type is a
    /// token verification failure, a 400 with a malformed JSON body, and a 500.
    public static final UUID INSUFFICIENT_ASSURANCE_ID = UUID.fromString("00000000-0000-0000-0000-0000000000d4");
    public static final UUID BAD_TOKEN_ID = UUID.fromString("00000000-0000-0000-0000-0000000000e5");
    public static final UUID UNPARSEABLE_400_ID = UUID.fromString("00000000-0000-0000-0000-0000000000f6");
    public static final UUID SERVER_ERROR_ID = UUID.fromString("00000000-0000-0000-0000-000000000107");

    /// Sentinel id for a 400 whose problem type is missing-kvk-number: a verified round that proved no KvK number.
    public static final UUID MISSING_KVK_ID = UUID.fromString("00000000-0000-0000-0000-000000000118");

    private static final String MISSING_KVK_BODY = "{\"type\":\"urn:asr:problem:missing-kvk-number\",\"title\":\"eHerkenning round proved no KvK number\",\"status\":400}";
    private static final String INSUFFICIENT_ASSURANCE_BODY = "{\"type\":\"urn:asr:problem:insufficient-assurance\",\"title\":\"eHerkenning assurance level too low\",\"status\":400}";
    private static final String BAD_TOKEN_BODY = "{\"type\":\"urn:asr:problem:eherkenning-token\",\"title\":\"Invalid token\",\"status\":400}";

    private static final String MATCHED_BODY = "{\"matched\":true,\"flagged\":false}";
    private static final String MISMATCH_BODY = "{\"matched\":false,\"flagged\":true}";
    private static final String ABANDONED_BODY = "{\"matched\":false,\"flagged\":false}";

    /// Counts forwards reaching this stub. A step-up replayed out of browser history must add nothing to it: forwarding
    /// a second time would record a step-up the applicant never performed.
    private static final AtomicInteger FORWARDS = new AtomicInteger();

    /// The status of every reply this stub served, in order, so a test can prove which refusal actually reached
    /// the BFF.
    private static final List<Integer> SERVED_STATUSES = new CopyOnWriteArrayList<>();

    private HttpServer server;

    /// The statuses served since the last [#resetForwards].
    public static List<Integer> servedStatuses() {
        return List.copyOf(SERVED_STATUSES);
    }

    /// The number of forwards seen since the last [#resetForwards].
    public static int forwardCount() {
        return FORWARDS.get();
    }

    /// Drops the count, so each test measures only its own forwards.
    public static void resetForwards() {
        FORWARDS.set(0);
        SERVED_STATUSES.clear();
    }

    @Override
    public Map<String, String> start() {
        try {
            server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot bind the recording step-up upstream on a free localhost port", e);
        }
        server.createContext("/", RecordingStepUpUpstreamTestResource::respond);
        server.start();
        var boundPort = server.getAddress().getPort();
        return Map.of("asr-service.api.url", "http://localhost:" + boundPort);
    }

    @Override
    public void stop() {
        if (server != null) {
            server.stop(0);
        }
    }

    private static void respond(HttpExchange exchange) throws IOException {
        try (exchange) {
            FORWARDS.incrementAndGet();
            var authorization = exchange.getRequestHeaders().getFirst("Authorization");
            var requestBody = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            var forwardedProperly = authorization != null && authorization.startsWith("Bearer ")
                    && requestBody.contains("\"token\"");
            var path = exchange.getRequestURI().getPath();
            var status = 200;
            var contentType = "application/json";
            var body = forwardedProperly ? outcomeFor(path) : ABANDONED_BODY;
            if (forwardedProperly && path.contains(INSUFFICIENT_ASSURANCE_ID.toString())) {
                status = 400;
                contentType = "application/problem+json";
                body = INSUFFICIENT_ASSURANCE_BODY;
            } else if (forwardedProperly && path.contains(MISSING_KVK_ID.toString())) {
                status = 400;
                contentType = "application/problem+json";
                body = MISSING_KVK_BODY;
            } else if (forwardedProperly && path.contains(BAD_TOKEN_ID.toString())) {
                status = 400;
                contentType = "application/problem+json";
                body = BAD_TOKEN_BODY;
            } else if (forwardedProperly && path.contains(UNPARSEABLE_400_ID.toString())) {
                status = 400;
                body = "{not json";
            } else if (forwardedProperly && path.contains(SERVER_ERROR_ID.toString())) {
                status = 500;
                body = "";
            }
            SERVED_STATUSES.add(status);
            var bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", contentType);
            exchange.sendResponseHeaders(status, bytes.length == 0 ? -1 : bytes.length);
            if (bytes.length > 0) {
                exchange.getResponseBody().write(bytes);
            }
        }
    }

    private static String outcomeFor(String path) {
        if (path.contains(MATCHED_ID.toString())) {
            return MATCHED_BODY;
        }
        if (path.contains(MISMATCH_ID.toString())) {
            return MISMATCH_BODY;
        }
        return ABANDONED_BODY;
    }
}
