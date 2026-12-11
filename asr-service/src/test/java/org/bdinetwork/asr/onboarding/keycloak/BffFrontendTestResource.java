package org.bdinetwork.asr.onboarding.keycloak;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import io.quarkus.test.common.QuarkusTestResourceLifecycleManager;

/// Launches the REAL packaged `asr-participant-portal` BFF (`quarkus-run.jar`) as a subprocess for the applicant
/// browser e2e (COMP-254, D1). The BFF is the thing under test — a forged token or an in-JVM stub would not prove the
/// anonymous `@PermitAll` intake proxy relays token-free, nor that a `requestor` completes a real code+PKCE login
/// through the BFF — so the e2e drives the same jar production ships.
///
/// The subprocess is wired to the e2e stack the sibling profile ([EHerkenningBrowserE2EProfile]) stands up: OIDC points
/// at the DevServices Keycloak on [E2EPorts#keycloakUrl] (realm `asr-participant`), and the `/api/*` proxy target points
/// at the asr-service under test on [E2EPorts#apiPort]. The dev client secret, the token-state encryption secret and the
/// Keycloak admin-client secret are passed explicitly because the packaged (prod-profile) app has no `%dev` defaults.
/// The BFF listens on its own free port, published to the test via [#BFF_BASE_URL_KEY].
///
/// Readiness is polled on the BFF's public root, which serves the SPA and needs no OIDC — Keycloak (a DevServices
/// container) only finishes starting during the asr-service boot that follows every test resource's `start()`, and
/// Quarkus web-app OIDC initialises its tenant lazily, so the BFF boots before Keycloak is reachable and the first login
/// navigation drives discovery once everything is up.
///
/// If the jar is missing the resource FAILS LOUDLY: the browser e2e cannot run without it, and a silent skip would be a
/// browser-UNVERIFIED green (build the BFF first: `mvn -f asr-participant-portal/pom.xml package -DskipTests`).
///
/// Do NOT migrate this to `@WithTestResource`: it starts every declared resource in the module before any test runs,
/// which reinstates exactly the module-wide coupling the restriction removes.
public class BffFrontendTestResource implements QuarkusTestResourceLifecycleManager {

    /// Config key the test reads (via `@ConfigProperty`) to learn the packaged BFF's base URL.
    public static final String BFF_BASE_URL_KEY = "e2e.bff.base-url";

    private static final Duration READY_TIMEOUT = Duration.ofSeconds(120);
    private static final Duration POLL_INTERVAL = Duration.ofMillis(500);

    private Process process;

    @Override
    public Map<String, String> start() {
        var jar = Path
                .of(System.getProperty("user.dir"), "..", "asr-participant-portal", "target", "quarkus-app",
                        "quarkus-run.jar")
                .toAbsolutePath().normalize();
        if (!Files.isRegularFile(jar)) {
            throw new IllegalStateException("Packaged asr-participant-portal BFF not found at " + jar
                    + " — run `./mvnw -f asr-participant-portal/pom.xml package` before the browser e2e");
        }

        var bffPort = E2EPorts.reserveFreePort();
        var baseUrl = "http://localhost:" + bffPort;
        var java = Path.of(System.getProperty("java.home"), "bin", "java").toString();
        var command = List.of(java, "-Dquarkus.http.host=localhost", "-Dquarkus.http.port=" + bffPort,
                "-Dquarkus.oidc.auth-server-url=" + E2EPorts.keycloakUrl() + "/realms/asr-participant",
                "-Dquarkus.oidc.credentials.secret=asr-frontend-dev-secret-do-not-use-in-prod",
                "-Dquarkus.oidc.token-state-manager.encryption-secret=dev-only-token-state-encryption-0123456789",
                // Quarkus builds the admin client eagerly and refuses client_credentials without a secret, so the jar
                // exits during startup without this even though the e2e never writes a locale.
                "-Dquarkus.keycloak.admin-client.client-secret=secret",
                "-Dasr-service.api.url=http://localhost:" + E2EPorts.apiPort(), "-jar", jar.toString());
        try {
            process = new ProcessBuilder(command).redirectErrorStream(true).inheritIO().start();
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot launch the packaged asr-participant-portal BFF: " + command, e);
        }
        awaitReady(baseUrl);
        return Map.of(BFF_BASE_URL_KEY, baseUrl);
    }

    @Override
    public void stop() {
        if (process != null) {
            process.destroy();
            try {
                if (!process.waitFor(10, java.util.concurrent.TimeUnit.SECONDS)) {
                    process.destroyForcibly();
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                process.destroyForcibly();
            }
        }
    }

    /// Polls the BFF's public root until it answers, so the test never races the subprocess boot.
    private void awaitReady(String baseUrl) {
        var client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
        var request = HttpRequest.newBuilder(URI.create(baseUrl + "/")).timeout(Duration.ofSeconds(2)).GET().build();
        var deadline = System.nanoTime() + READY_TIMEOUT.toNanos();
        while (System.nanoTime() < deadline) {
            if (!process.isAlive()) {
                throw new IllegalStateException(
                        "The packaged asr-participant-portal BFF exited during startup (code " + process.exitValue()
                                + ")");
            }
            try {
                HttpResponse<Void> response = client.send(request, HttpResponse.BodyHandlers.discarding());
                if (response.statusCode() < 500) {
                    return;
                }
            } catch (IOException e) {
                // Not up yet; keep polling until the deadline.
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException("Interrupted while waiting for the BFF to become ready", e);
            }
            try {
                Thread.sleep(POLL_INTERVAL.toMillis());
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException("Interrupted while waiting for the BFF to become ready", e);
            }
        }
        stop();
        throw new IllegalStateException(
                "The packaged asr-participant-portal BFF did not become ready within " + READY_TIMEOUT);
    }
}
