package org.bdinetwork.asr.onboarding.keycloak;

import java.util.Map;

import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.containers.wait.strategy.WaitAllStrategy;

import io.quarkus.test.common.QuarkusTestResourceLifecycleManager;

/// Starts a credential-free Mailpit SMTP sink container for the tests that assert on dispatched mail. Mailpit accepts
/// mail on 1025 and exposes a capture REST API plus the web UI on 8025; the access-code email Keycloak dispatches lands
/// here, where the test can read it back.
///
/// quarkus-mailer Dev Services is deliberately NOT used: it captures only the Quarkus app's own mail, never Keycloak's.
/// Keycloak runs in its own dev-services container and reaches this sibling Mailpit via `host.docker.internal:<Mailpit's
/// mapped 1025>`, which the test patches into the realm SMTP config at runtime. `host.docker.internal` resolves inside
/// containers on Docker Desktop natively, and on Linux CI via the `host.docker.internal:host-gateway` extra host
/// injected into every container by [HostDockerInternalCmdModifier] (a globally-registered Testcontainers
/// [org.testcontainers.core.CreateContainerCmdModifier]) — so the same host hop works in both places.
public class MailpitTestResource implements QuarkusTestResourceLifecycleManager {

    /// Config key carrying the SMTP host Keycloak dials; the test reads it to patch the realm's `smtpServer.host`.
    public static final String SMTP_HOST_PROPERTY = "mailpit.smtp.host";

    /// Config key carrying the host-mapped SMTP port; the test reads it to patch the realm's `smtpServer.port`.
    public static final String SMTP_PORT_PROPERTY = "mailpit.smtp.port";

    /// Config key carrying the host-mapped REST/UI port; the test reads it to poll the capture API from the host JVM.
    public static final String API_PORT_PROPERTY = "mailpit.api.port";

    /// Config key carrying the host address for the host-side app to reach the sink.
    public static final String API_HOST_PROPERTY = "mailpit.api.host";

    /// Config key carrying the local host address (127.0.0.1) for the host-side app to reach the sink.
    public static final String SMTP_LOCAL_HOST_PROPERTY = "mailpit.smtp.local-host";

    /// Hostname every container resolves to the host running the test (Docker Desktop native; Linux
    /// via [HostDockerInternalCmdModifier]).
    private static final String DOCKER_HOST_ALIAS = "host.docker.internal";
    private static final int SMTP_PORT = 1025;
    private static final int API_PORT = 8025;

    private GenericContainer<?> mailpit;

    @Override
    public Map<String, String> start() {
        mailpit = new GenericContainer<>("axllent/mailpit:v1.21.1").withExposedPorts(SMTP_PORT, API_PORT)
                .waitingFor(new WaitAllStrategy()
                        .withStrategy(Wait.forHttp("/readyz").forPort(API_PORT).forStatusCode(200))
                        .withStrategy(Wait.forListeningPort()));
        mailpit.start();
        return Map.of(
                // Keycloak reaches the sink back through the host on Mailpit's mapped SMTP port.
                SMTP_HOST_PROPERTY, DOCKER_HOST_ALIAS, SMTP_LOCAL_HOST_PROPERTY, mailpit.getHost(), SMTP_PORT_PROPERTY,
                String.valueOf(mailpit.getMappedPort(SMTP_PORT)),
                // The host-side test JVM reads captured mail via the mapped API port.
                API_HOST_PROPERTY, mailpit.getHost(),
                API_PORT_PROPERTY, String.valueOf(mailpit.getMappedPort(API_PORT)));
    }

    @Override
    public void stop() {
        if (mailpit != null) {
            mailpit.stop();
        }
    }
}
