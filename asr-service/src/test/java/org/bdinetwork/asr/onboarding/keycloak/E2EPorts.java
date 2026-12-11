package org.bdinetwork.asr.onboarding.keycloak;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.util.concurrent.ThreadLocalRandom;

/// The localhost ports the real-browser e2e harness (issue #67, ADR-00015) runs on, shared between
/// [EHerkenningBrowserE2EProfile] (which pins Keycloak and the Quarkus HTTP test port to them) and
/// [BffFrontendTestResource] (which points the packaged `asr-participant-portal` BFF subprocess at them).
///
/// The realm exports hardcode `http://localhost:8888` (Keycloak) on their front channel — the dev coordinate. That dev
/// port is usually occupied by a developer's running `quarkus:dev`, so the harness runs Keycloak and the API on distinct
/// ports and [EHerkenningBrowserE2EProfile] rewrites the realm front channel to them at import time. The rewrite keeps
/// the browser's Keycloak origin and the token's `iss` on the SAME port, so the split-horizon `iss` check the broker
/// userinfo call performs still holds (the reason KC_HOSTNAME is pinned to the full URL).
///
/// The ports are chosen DYNAMICALLY — a free, OS-assigned localhost port per JVM run — rather than pinned to fixed
/// values (issue #95). Fixed ports made two concurrent runs on the same host (parallel worktrees, or two `mvnw verify`)
/// collide with `java.net.BindException: Address already in use`, producing false reds. Each port is allocated once,
/// lazily, the first time it is read, and the chosen value is held for the life of the JVM so every reader in the run
/// sees the same Keycloak and API. All derived coordinates ([#keycloakUrl], [#apiUrl], the realm front-channel rewrite)
/// flow from the chosen values.
///
/// Keycloak's DevServices port and the Quarkus HTTP test port must be KNOWN before startup — they are passed to Quarkus
/// as config — so they are chosen by RESERVE-THEN-RELEASE ([#reserveFreePort]): a port is bound, then released for
/// Quarkus/DevServices to bind. The reserve→bind window cannot be closed, since Quarkus, not this class, does the
/// eventual bind; the port is therefore taken from below the ephemeral range, where neither the OS (for an outgoing
/// connection) nor Docker (for a container's published port) hands one out during that window.
///
/// The chosen ports are stored in JVM-wide **system properties** rather than plain static fields: Quarkus resolves a
/// test's config overrides in its augmentation classloader but runs a
/// [io.quarkus.test.common.QuarkusTestResourceLifecycleManager] (the BFF subprocess launcher) in a separate runtime
/// classloader, and static fields are NOT shared across classloaders — so a plain static holder allocates twice,
/// KC_HOSTNAME / the realm rewrite land on one port and the BFF's OIDC/proxy targets on another, and the browser
/// redirects to a Keycloak port nothing listens on. System properties live on the one JVM-global
/// [System#getProperties] table every classloader shares, so the first reader's choice is seen by all the rest in
/// the run.
final class E2EPorts {

    /// The dev Keycloak front-channel coordinate hardcoded in the realm exports.
    static final String DEV_KEYCLOAK_URL = "http://localhost:8888";

    /// JVM-wide system-property keys the chosen ports are published under, so every classloader in the run reads the
    /// same values (see the class memo).
    private static final String KEYCLOAK_PORT_PROPERTY = "e2e.keycloak.port";
    private static final String API_PORT_PROPERTY = "e2e.api.port";

    /// The lowest port [#reserveFreePort] returns.
    static final int FIRST_PORT = 20000;

    /// The highest port [#reserveFreePort] returns: just below the Linux ephemeral range.
    static final int LAST_PORT = 32767;

    private static final int ATTEMPTS = 100;

    /// Keycloak's front-channel port for the e2e run (a free OS-assigned localhost port, distinct from the dev `:8888`
    /// a running `quarkus:dev` holds).
    static int keycloakPort() {
        allocate();
        return Integer.getInteger(KEYCLOAK_PORT_PROPERTY);
    }

    /// The Quarkus HTTP test port for the e2e run (a free OS-assigned localhost port, distinct from the dev `:8181`).
    static int apiPort() {
        allocate();
        return Integer.getInteger(API_PORT_PROPERTY);
    }

    static String keycloakUrl() {
        return "http://localhost:" + keycloakPort();
    }

    static String apiUrl() {
        return "http://localhost:" + apiPort();
    }

    /// Reserves the two pre-startup ports once per run, ensuring they differ, and publishes them into the shared system
    /// properties. Synchronizing on the system [java.util.Properties] makes the first caller across ALL classloaders
    /// win; later callers (any classloader) short-circuit on the already-set keys.
    private static void allocate() {
        var properties = System.getProperties();
        synchronized (properties) {
            if (properties.getProperty(KEYCLOAK_PORT_PROPERTY) != null) {
                return;
            }
            int keycloakPort = reserveFreePort();
            int apiPort = reserveFreePort();
            while (apiPort == keycloakPort) {
                apiPort = reserveFreePort();
            }
            properties.setProperty(KEYCLOAK_PORT_PROPERTY, String.valueOf(keycloakPort));
            properties.setProperty(API_PORT_PROPERTY, String.valueOf(apiPort));
        }
    }

    /// Returns a localhost port in [#FIRST_PORT] to [#LAST_PORT] that is free now, for a caller that binds it later.
    /// Callers that bind in-process should bind `0` directly instead.
    ///
    /// @implNote The range lies below the ephemeral ranges of Linux (32768 up) and of macOS and Windows (49152 up),
    ///           which the OS and Docker draw from while this caller waits to bind.
    static int reserveFreePort() {
        for (var attempt = 0; attempt < ATTEMPTS; attempt++) {
            var port = ThreadLocalRandom.current().nextInt(FIRST_PORT, LAST_PORT + 1);
            try (var socket = new ServerSocket()) {
                socket.setReuseAddress(true);
                socket.bind(new InetSocketAddress("localhost", port));
                return port;
            } catch (IOException taken) {
                // another process holds this one; draw again
            }
        }
        throw new UncheckedIOException(new IOException(
                "No free localhost port in " + FIRST_PORT + "-" + LAST_PORT + " after " + ATTEMPTS + " attempts"));
    }

    private E2EPorts() {
    }
}
