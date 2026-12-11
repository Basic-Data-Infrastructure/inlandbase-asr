package org.bdinetwork.asr.onboarding.keycloak;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.SocketException;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;

import org.testcontainers.containers.Container.ExecResult;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.utility.DockerImageName;

import io.quarkus.test.junit.QuarkusTestProfile;

/// Brings the dev-services Keycloak and the admin-client online under the test profile so the live
/// [KeycloakApplicantAccountProvisioner] can be exercised against a real Keycloak. The values mirror the existing `%dev`
/// admin-client configuration (TDR-CORE-0110 — no new production config is introduced); they are test-only overrides
/// pointing at the same realm export.
public class KeycloakProvisioningTestProfile implements QuarkusTestProfile {

    /// The host + port `asr-participant-realm.json`'s external-claims-mapper "remoteEndpoint" hardcodes for `%dev` to
    /// call back into this app; matches `%dev.quarkus.http.port` (application.properties). Search key ONLY —
    /// [#rewriteMapperCallbackPort] replaces it in a temp copy with [#MAPPER_CALLBACK_HOST] below, it is never dialed by
    /// a test.
    private static final String DEV_MAPPER_CALLBACK_HOST_PORT = "host.docker.internal:8181";

    /// The host [#rewriteMapperCallbackPort] substitutes for [#DEV_MAPPER_CALLBACK_HOST_PORT] in the temp realm copy
    /// tests actually import, and the first candidate [#detectCallbackHost] tries. Docker Desktop and a bare Linux
    /// dockerd both answer on it, the latter via [HostDockerInternalCmdModifier]'s `host-gateway` extra host.
    ///
    /// It is a candidate, never an assumption: a VM-backed engine (Rancher Desktop, Colima) resolves `host-gateway` to
    /// the VM's own bridge rather than the laptop, so [#detectCallbackHost] keeps this value only when a container
    /// really opens a connection back through it. A Testcontainers `exposeHostPorts` ambassador was tried first and
    /// rejected: dev-services creates the Keycloak container straight through the docker-java client, bypassing the
    /// lifecycle hook that wires `host.testcontainers.internal` into a container's `/etc/hosts`.
    private static final String MAPPER_CALLBACK_HOST = "host.docker.internal";

    /// Knobs for the reachability probe in [#detectCallbackHost]. The timeout is per candidate and deliberately short:
    /// a wrong address fails by dropped SYN, so the whole sweep must stay far under the ~67s the mapper itself would
    /// burn on one.
    private static final String PROBE_IMAGE = "alpine:3.20";
    private static final String PROBE_LIFETIME_SECONDS = "120";
    private static final int CONNECT_TIMEOUT_SECONDS = 2;
    private static final int CONNECT_SAMPLES = 3;
    private static final int ACCEPT_TIMEOUT_MILLIS = 2_000;
    private static final int LISTEN_BACKLOG = 128;
    private static final int IPV4_BYTES = 4;
    private static final Pattern DEFAULT_GATEWAY = Pattern.compile("default via (\\S+)");
    private static final Pattern NAMESERVER = Pattern.compile("(?m)^\\s*nameserver\\s+(\\S+)");

    /// JVM-wide system-property keys the reserved port and rewritten realm path are published under (see
    /// [#allocate]). Quarkus calls [#getConfigOverrides] from a fresh profile instance per test class — and again per
    /// test method to decide whether the running app can be reused — so computing a new port and a new temp realm copy
    /// on every call would desync the two and force a reboot before every test; a JVM-wide, allocate-once value (same
    /// idiom as [EHerkenningBrowserE2EProfile]'s [E2EPorts]) keeps every call returning the identical override map,
    /// which is also what lets [KeycloakSystemProvisionerIT] and its siblings share ONE app instance.
    private static final String HTTP_TEST_PORT_PROPERTY = "keycloak-provisioning-test.http-test-port";
    private static final String REWRITTEN_REALM_PATH_PROPERTY = "keycloak-provisioning-test.rewritten-realm-path";

    @Override
    public Map<String, String> getConfigOverrides() {
        // The Keycloak dev-services port is left to dev-services (auto-assigned) to
        // avoid colliding with a leaked container on a fixed port; Quarkus wires the
        // admin-client server-url to the started container automatically.
        var overrides = new HashMap<String, String>();
        overrides.put("quarkus.keycloak.devservices.enabled", "true");
        // %test disables the OIDC tenant by default (no auth-server-url without a
        // Keycloak DevService — see application.properties). This profile brings a
        // live Keycloak up, so re-enable the tenant for the tests that federate the
        // eHerkenning broker and validate realm-minted tokens.
        overrides.put("quarkus.oidc.tenant-enabled", "true");
        var keycloakDir = System.getProperty("user.dir") + "/src/dev-services/keycloak/";
        allocate(keycloakDir);

        // The external-claims-mapper's remote callback needs this app itself reachable on a KNOWN port (it dials
        // MAPPER_CALLBACK_HOST). A fixed port (e.g. matching %dev's 8181) would collide with a developer's
        // already-running `quarkus:dev` on that same port — real, not hypothetical, the exact failure mode
        // E2EPorts documents for the browser-e2e harness (issue #95). So reserve a free port instead and rewrite
        // a temp copy of the realm import to dial it.
        overrides.put("quarkus.http.test-port", System.getProperty(HTTP_TEST_PORT_PROPERTY));
        // Quarkus's %test default (quarkus.http.host) binds the test HTTP listener to "localhost" only, which the
        // callback above can never reach — the request arrives over the container engine's bridge interface, not
        // loopback, and "localhost"-only sockets refuse connections on any other interface (observed as a plain TCP
        // connection-refused, no route/DNS problem at all — COMP-976 integration fix). This profile needs the
        // Keycloak container calling back IN, so bind every interface.
        overrides.put("quarkus.http.host", "0.0.0.0");

        // Import BOTH realms (TDR-CORE-0108): the application 'asr-participant' realm and the
        // simulated eHerkenning broker realm it federates. asr-participant-realm.json must
        // load first — it declares the eherkenning-sim IdP that brokers the sibling.
        overrides.put("quarkus.keycloak.devservices.realm-path",
                System.getProperty(REWRITTEN_REALM_PATH_PROPERTY) + "," + keycloakDir + "eherkenning-sim-realm.json");
        overrides.put("quarkus.keycloak.devservices.resource-aliases.login-theme",
                keycloakDir + "keycloak-login-theme.jar");
        overrides.put("quarkus.keycloak.devservices.resource-mappings.login-theme",
                "/opt/keycloak/providers/keycloak-theme.jar");
        // asr-participant-realm.json's "legal_identifiers" scope uses the external-claims-mapper protocol mapper
        // (COMP-470); mirror the %dev resource-alias/mapping (application.properties) so the SPI provider is
        // actually loaded into this test's dev-services Keycloak too — without it, Keycloak silently has no
        // provider for that mapper id and the claim never lands in minted tokens.
        overrides.put("quarkus.keycloak.devservices.resource-aliases.external-claims-mapper",
                keycloakDir + "external-claims-mapper.jar");
        overrides.put("quarkus.keycloak.devservices.resource-mappings.external-claims-mapper",
                "/opt/keycloak/providers/external-claims-mapper.jar");
        overrides.put("quarkus.keycloak.admin-client.enabled", "true");
        overrides.put("asr.onboarding.keycloak.realm", "asr-participant");
        return overrides;
    }

    /// Reserves the test HTTP port and rewrites the realm import once per run, publishing both into JVM-wide system
    /// properties so every later call (any instance, any classloader) sees the same values — same synchronized,
    /// allocate-once approach as [E2EPorts#allocate].
    private static void allocate(String keycloakDir) {
        var properties = System.getProperties();
        synchronized (properties) {
            if (properties.getProperty(HTTP_TEST_PORT_PROPERTY) != null) {
                return;
            }
            var port = reserveFreePort();
            var callbackHost = detectCallbackHost();
            var rewrittenRealmPath = rewriteMapperCallbackPort(Path.of(keycloakDir, "asr-participant-realm.json"),
                    callbackHost,
                    port);
            properties.setProperty(HTTP_TEST_PORT_PROPERTY, String.valueOf(port));
            properties.setProperty(REWRITTEN_REALM_PATH_PROPERTY, rewrittenRealmPath);
        }
    }

    /// Reserves a free localhost port by binding a throwaway [ServerSocket] on port `0`, reading the OS-assigned port
    /// and releasing the socket so Quarkus can bind it later — same reserve-then-release approach as
    /// [EHerkenningBrowserE2EProfile], with the same small, accepted reserve→bind race window.
    private static int reserveFreePort() {
        try (var socket = new ServerSocket()) {
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress("localhost", 0));
            return socket.getLocalPort();
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot reserve a free localhost port for the Keycloak-backed test profile",
                    e);
        }
    }

    /// Writes a temp copy of the realm import with [#DEV_MAPPER_CALLBACK_HOST_PORT] replaced by `callbackHost` and the
    /// dynamically reserved test `port`, and returns its absolute path.
    private static String rewriteMapperCallbackPort(Path source, String callbackHost, int port) {
        try {
            var rewritten = Files.readString(source, StandardCharsets.UTF_8).replace(DEV_MAPPER_CALLBACK_HOST_PORT,
                    callbackHost + ":" + port);
            var target = Files.createTempFile("test-" + source.getFileName(), ".json");
            target.toFile().deleteOnExit();
            Files.writeString(target, rewritten, StandardCharsets.UTF_8);
            return target.toAbsolutePath().toString();
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot rewrite realm import " + source, e);
        }
    }

    /// Picks the address the Keycloak dev-services container must dial to reach this app's test HTTP listener.
    ///
    /// Reachability is measured, never deduced. This JVM binds a throwaway listener on every interface and a probe
    /// container dials each candidate. The previous version returned the probe's `/etc/resolv.conf` nameserver, which
    /// conflates "answers DNS for this container" with "carries TCP to the laptop", and the mapper's `failOnError=false`
    /// turns the wrong guess into a ~67s connect timeout and a silently claim-less token.
    ///
    /// Answering once is not the bar, because several addresses answer and they are not equally dependable. A Rancher VM
    /// holds two paths: `eth0` on a usermode-NAT network whose gateway doubles as its DNS server, and `rd1` on a
    /// `socket_vmnet` bridge to the host. Taking whichever answered first picked, across four runs on one machine, the
    /// bridge twice, a physical NIC once and a VPN tunnel endpoint once — all reachable at that instant, three of them
    /// by a path that can go away underneath the realm import already written with them. So the winner is the
    /// **bridge**: the candidate whose connection came back from a source address on its own network, which is what
    /// makes it one L2 hop from the engine's VM rather than something the host merely forwards to. Anything else is a
    /// fallback, taken only if no bridge answers.
    ///
    /// @throws IllegalStateException if nothing connects — a broken harness, which is worth failing on immediately
    ///                               rather than leaving every `legal_identifiers` assertion to time out one by one
    private static String detectCallbackHost() {
        try (var listener = new ServerSocket()) {
            listener.setReuseAddress(true);
            listener.bind(new InetSocketAddress("0.0.0.0", 0), LISTEN_BACKLOG);
            listener.setSoTimeout(ACCEPT_TIMEOUT_MILLIS);
            try (var probe = new GenericContainer<>(DockerImageName.parse(PROBE_IMAGE))
                    .withCommand("sleep", PROBE_LIFETIME_SECONDS)) {
                probe.start();
                var hostNetworks = hostSiteLocalNetworks();
                var candidates = candidateHosts(probe, hostNetworks.keySet());
                String fallback = null;
                for (var candidate : candidates) {
                    var reachability = dial(probe, candidate, listener);
                    if (!reachability.connected()) {
                        continue;
                    }
                    // The engine's own name for the host is the engine's contract, not a guess, so it needs no
                    // bridge test — and returning here keeps the common Docker Desktop case one probe long.
                    if (candidate.equals(MAPPER_CALLBACK_HOST)
                            || reachability.isBridgeTo(candidate, hostNetworks)) {
                        return candidate;
                    }
                    fallback = fallback == null ? candidate : fallback;
                }
                if (fallback != null) {
                    return fallback;
                }
                throw new IllegalStateException(
                        "No address reaches this test JVM from a container, so the external-claims-mapper "
                                + "callback cannot work and legal_identifiers would be absent from every "
                                + "minted token. Tried " + candidates
                                + ". Check the container engine's host networking.");
            }
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot probe the container-to-host callback address", e);
        }
    }

    /// What one candidate proved: whether it connects at all, and the source address those connections arrived from —
    /// the two facts [#detectCallbackHost] ranks on.
    private record Reachability(boolean connected, Optional<InetAddress> peer) {

        private static final Reachability UNREACHABLE = new Reachability(false, Optional.empty());

        /// Whether `candidate` is the host end of a link the container sits on directly, rather than an address the
        /// host is merely willing to forward to. A bridged engine VM holds an address on that same segment, so its
        /// packets arrive carrying one; a usermode stack or a route hands over packets sourced from somewhere else.
        boolean isBridgeTo(String candidate, Map<String, Integer> hostNetworks) {
            var prefixLength = hostNetworks.get(candidate);
            return prefixLength != null && peer.map(source -> sameNetwork(source, candidate, prefixLength))
                    .orElse(false);
        }
    }

    /// Dials `host` from inside the probe [#CONNECT_SAMPLES] times, reporting it reachable only if every sample
    /// completed a handshake. One success is not enough: the usermode-NAT gateway answers intermittently — measured up
    /// on 3 samples out of 15 across 30 seconds — so a single connect selects it about one run in five, and the mapper
    /// callback then times out mid-test exactly as it did before any of this existed.
    ///
    /// BusyBox `nc` has no `-z`, so each sample is a plain connect with stdin closed: it exits 0 only once the handshake
    /// completed. Accepting each one yields the source address the packets carried, which is what
    /// [Reachability#isBridgeTo] reads.
    private static Reachability dial(GenericContainer<?> probe, String host, ServerSocket listener) {
        var peer = Optional.<InetAddress>empty();
        for (var sample = 0; sample < CONNECT_SAMPLES; sample++) {
            var connected = execInProbe(probe, "sh", "-c",
                    "nc -w %d %s %d </dev/null".formatted(CONNECT_TIMEOUT_SECONDS, host, listener.getLocalPort()))
                    .map(result -> result.getExitCode() == 0)
                    .orElse(false);
            if (!connected) {
                return Reachability.UNREACHABLE;
            }
            var source = accept(listener);
            if (source.isPresent()) {
                peer = source;
            }
        }
        return new Reachability(true, peer);
    }

    /// The source address of one pending connection, draining it so the next sample's accept stays paired with the
    /// sample that caused it. Empty when nothing arrives in time, which downgrades the candidate to a fallback rather
    /// than rejecting it: it did connect.
    private static Optional<InetAddress> accept(ServerSocket listener) {
        try (var accepted = listener.accept()) {
            return Optional.ofNullable(accepted.getInetAddress());
        } catch (IOException e) {
            return Optional.empty();
        }
    }

    /// Addresses worth trying, most dependable first: the conventional Docker name, the container's own default
    /// gateway, then every site-local address this host holds — a vmnet-backed engine bridges to one of those.
    ///
    /// A DNS server is tried LAST: forwarding TCP is incidental to its job, and on a VM-backed engine it is the
    /// usermode-NAT gateway. Order only breaks ties, though — [#detectCallbackHost] prefers a bridge wherever it sits in
    /// this list, because on any given host several of these answer and enumeration order says nothing about which.
    private static Set<String> candidateHosts(GenericContainer<?> probe, Set<String> hostAddresses) {
        var candidates = new LinkedHashSet<String>();
        candidates.add(MAPPER_CALLBACK_HOST);
        candidates.addAll(capture(probe, DEFAULT_GATEWAY, "ip", "route", "show", "default"));
        candidates.addAll(hostAddresses);
        candidates.addAll(capture(probe, NAMESERVER, "cat", "/etc/resolv.conf"));
        return candidates;
    }

    /// Every site-local IPv4 address on an up, non-tunnel interface, mapped to its network prefix length so
    /// [Reachability#isBridgeTo] can tell which segment each one owns. This is where a VM-backed engine's bridge address
    /// (e.g. `192.168.205.1`) comes from.
    ///
    /// Point-to-point interfaces are skipped. A VPN tunnel endpoint is site-local and does answer the probe, but it is
    /// an address of a remote network this host happens to terminate, not of a segment the engine's VM shares — and it
    /// disappears on a re-key or a drop, mid-run, after the realm import has already been written with it.
    private static Map<String, Integer> hostSiteLocalNetworks() {
        var networks = new LinkedHashMap<String, Integer>();
        try {
            for (var networkInterface : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!networkInterface.isUp() || networkInterface.isLoopback() || networkInterface.isPointToPoint()) {
                    continue;
                }
                for (var interfaceAddress : networkInterface.getInterfaceAddresses()) {
                    var address = interfaceAddress.getAddress();
                    if (address instanceof Inet4Address && address.isSiteLocalAddress()) {
                        networks.put(address.getHostAddress(), (int) interfaceAddress.getNetworkPrefixLength());
                    }
                }
            }
        } catch (SocketException e) {
            // A host that cannot enumerate its own interfaces still has the container-derived candidates to try.
            return Map.of();
        }
        return networks;
    }

    /// Whether `peer` and `candidate` sit in the same IPv4 network of `prefixLength` bits.
    private static boolean sameNetwork(InetAddress peer, String candidate, int prefixLength) {
        try {
            var peerBytes = peer.getAddress();
            var candidateBytes = InetAddress.getByName(candidate).getAddress();
            return peerBytes.length == IPV4_BYTES && candidateBytes.length == IPV4_BYTES
                    && network(peerBytes, prefixLength) == network(candidateBytes, prefixLength);
        } catch (UnknownHostException e) {
            return false;
        }
    }

    private static int network(byte[] address, int prefixLength) {
        var value = ((address[0] & 0xff) << 24) | ((address[1] & 0xff) << 16) | ((address[2] & 0xff) << 8)
                | (address[3] & 0xff);
        return prefixLength == 0 ? 0 : value & (int) (-1L << (Integer.SIZE - prefixLength));
    }

    /// Runs `command` in the probe and returns every capture group 1 that `pattern` finds in its stdout.
    private static List<String> capture(GenericContainer<?> probe, Pattern pattern, String... command) {
        return execInProbe(probe, command)
                .map(ExecResult::getStdout)
                .map(stdout -> pattern.matcher(stdout).results().map(match -> match.group(1)).toList())
                .orElseGet(List::of);
    }

    /// Best-effort exec: a candidate this cannot even ask about is simply one that does not answer, and the caller has
    /// others to try.
    private static Optional<ExecResult> execInProbe(GenericContainer<?> probe, String... command) {
        try {
            return Optional.of(probe.execInContainer(command));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Optional.empty();
        } catch (IOException e) {
            return Optional.empty();
        }
    }
}
