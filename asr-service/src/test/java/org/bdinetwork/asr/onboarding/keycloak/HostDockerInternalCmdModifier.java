package org.bdinetwork.asr.onboarding.keycloak;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import org.testcontainers.core.CreateContainerCmdModifier;

import com.github.dockerjava.api.command.CreateContainerCmd;
import com.github.dockerjava.api.model.HostConfig;

/// Adds `host.docker.internal:host-gateway` as an extra host to every container Testcontainers creates, so containers
/// can reach the host running the test by that name.
///
/// Why globally, and why this hook: Docker Desktop (dev macOS) injects `host.docker.internal` into containers
/// automatically, but the Docker engine on Linux CI runners does not — there it must be added explicitly with the
/// special `host-gateway` value (Docker 20.10+). The container that needs it, the Keycloak dev-service that dispatches
/// the access-code mail to the sibling Mailpit sink ([MailpitTestResource]), is created by Quarkus at augmentation,
/// before any `QuarkusTestResourceLifecycleManager#start` runs — so it cannot be patched from a test resource.
/// Testcontainers loads every [CreateContainerCmdModifier] via the ServiceLoader (see `META-INF/services`) and applies
/// it at container-create time for ALL containers, ordering-independent — the one hook that reaches the Quarkus-managed
/// container. Redundant-but-harmless on Docker Desktop.
public class HostDockerInternalCmdModifier implements CreateContainerCmdModifier {

    private static final String EXTRA_HOST = "host.docker.internal:host-gateway";

    @Override
    public CreateContainerCmd modify(CreateContainerCmd createContainerCmd) {
        HostConfig hostConfig = createContainerCmd.getHostConfig();
        if (hostConfig == null) {
            hostConfig = new HostConfig();
            createContainerCmd.withHostConfig(hostConfig);
        }
        String[] existing = hostConfig.getExtraHosts();
        if (existing != null && Arrays.asList(existing).contains(EXTRA_HOST)) {
            return createContainerCmd;
        }
        List<String> merged = new ArrayList<>();
        if (existing != null) {
            merged.addAll(Arrays.asList(existing));
        }
        merged.add(EXTRA_HOST);
        hostConfig.withExtraHosts(merged.toArray(new String[0]));
        return createContainerCmd;
    }
}
