package org.bdinetwork.asr.onboarding.keycloak;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.util.HashSet;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

/// Plain-JUnit proof of the dynamic free-port allocation that removes the fixed `8889`/`18181`/`18000` collisions
/// between concurrent e2e runs (issue #95). No Quarkus, no Keycloak — only the [E2EPorts] reserve-then-release primitive
/// and its per-JVM singleton holder.
class E2EPortsTest {

    @Test
    @DisplayName("reserveFreePort returns a port that is actually bindable after release")
    void reservedPortIsBindable() {
        int port = E2EPorts.reserveFreePort();
        assertThat(port).isBetween(1, 65535);
        // Released by reserveFreePort, so a real server can bind it now — proving
        // the reserve-then-release leaves the port free for Quarkus/DevServices.
        assertThatCode(() -> {
            try (var socket = new ServerSocket()) {
                socket.setReuseAddress(true);
                socket.bind(new InetSocketAddress("localhost", port));
            }
        }).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("reserveFreePort stays below the ephemeral ranges the OS and Docker hand ports out from")
    void reservedPortIsBelowTheEphemeralRange() {
        for (int i = 0; i < 50; i++) {
            assertThat(E2EPorts.reserveFreePort()).isBetween(E2EPorts.FIRST_PORT, E2EPorts.LAST_PORT)
                    .isLessThan(32768);
        }
    }

    @Test
    @DisplayName("repeated reservations yield distinct ports (no reserve-then-reserve collision)")
    void repeatedReservationsAreDistinct() {
        var ports = new HashSet<Integer>();
        // Hold each reserved socket open so the OS cannot hand the same ephemeral
        // port back on the next reservation, mimicking two ports live at once.
        var held = new ServerSocket[8];
        try {
            for (int i = 0; i < held.length; i++) {
                int port = E2EPorts.reserveFreePort();
                ports.add(port);
                held[i] = bind(port);
            }
        } finally {
            for (var socket : held) {
                close(socket);
            }
        }
        assertThat(ports).hasSize(held.length);
    }

    @Test
    @DisplayName("keycloakPort and apiPort are distinct and stable across reads (one allocation per JVM)")
    void chosenPortsAreDistinctAndStable() {
        int keycloak = E2EPorts.keycloakPort();
        int api = E2EPorts.apiPort();
        assertThat(keycloak).isNotEqualTo(api);
        // The holder allocates once; every later read sees the same values, so all
        // readers in a run agree on the Keycloak and API coordinates.
        assertThat(E2EPorts.keycloakPort()).isEqualTo(keycloak);
        assertThat(E2EPorts.apiPort()).isEqualTo(api);
        assertThat(E2EPorts.keycloakUrl()).isEqualTo("http://localhost:" + keycloak);
        assertThat(E2EPorts.apiUrl()).isEqualTo("http://localhost:" + api);
    }

    private static ServerSocket bind(int port) {
        try {
            var socket = new ServerSocket();
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress("localhost", port));
            return socket;
        } catch (IOException e) {
            throw new IllegalStateException("Cannot hold reserved port " + port, e);
        }
    }

    private static void close(ServerSocket socket) {
        if (socket == null) {
            return;
        }
        try {
            socket.close();
        } catch (IOException ignored) {
            // closing a test fixture socket; nothing actionable
        }
    }
}
