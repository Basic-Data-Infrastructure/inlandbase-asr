package org.bdinetwork.asr.testsupport;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.startupcheck.OneShotStartupCheckStrategy;
import org.testcontainers.utility.MountableFile;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.dataformat.yaml.YAMLMapper;

/// keycloak-config-cli (kcc) as a one-shot container against a Keycloak container on the same Testcontainers network,
/// and the environment file that feeds its `$(env:NAME)` variables (TDR-INLANDBASE-0090).
///
/// @apiNote [#IMAGE] is the one place the kcc build is pinned in this repository's tests.
/// @implNote kcc is configured only through its environment. The wrapper `sh -c 'java -jar …; echo KCC_EXIT=$?'` keeps
///           the container's own exit at zero: a container that exits non-zero fails Testcontainers' one-shot start and
///           is removed with its logs, so kcc's own exit code is printed after it and read back from the logs.
public final class KeycloakConfigCli {

    /// The kcc 6.6.0 release built against Keycloak 26.8.1 (organization import and Keycloak 26.8 support), pinned by
    /// the digest of its multi-arch index: it runs natively on amd64 and arm64 hosts, and a release tag does not move
    /// on. The same digest is in our registry as `cnclbdidashacr.azurecr.io/bdi/keycloak-config-cli:6.6.0-26.8.1`.
    public static final String IMAGE = "adorsys/keycloak-config-cli:6.6.0-26.8.1@sha256:1fafe0823820981c5d33d0e7682a27a817f4a178ab6933387a5c2fca366f92f2";

    private static final String EXIT_MARKER = "KCC_EXIT=";
    private static final String DEV_ONLY_REALMS_KEY = "devOnlyRealms";
    private static final YAMLMapper YAML = new YAMLMapper();

    private KeycloakConfigCli() {
    }

    /// Whether kcc deletes what it created earlier and no longer finds in the files.
    public enum RemoteState {
        ON, OFF
    }

    /// The outcome of one kcc container: its exit code and everything it logged.
    public record Run(long exitCode, String logs) {
    }

    /// An environment file: the variables kcc substitutes, and the selection of the dev-only realm files.
    public record EnvironmentFile(Map<String, String> variables, boolean devOnlyRealms) {
    }

    /// Reads `keycloak/realms/env/<name>.yaml`: a flat map from variable name to value, plus `devOnlyRealms`.
    public static EnvironmentFile environmentFile(Path file) throws IOException {
        JsonNode root = YAML.readTree(Files.readString(file));
        var variables = new LinkedHashMap<String, String>();
        root.properties().forEach(entry -> {
            if (!DEV_ONLY_REALMS_KEY.equals(entry.getKey())) {
                variables.put(entry.getKey(), entry.getValue().asText());
            }
        });
        return new EnvironmentFile(Map.copyOf(variables), root.path(DEV_ONLY_REALMS_KEY).asBoolean(false));
    }

    /// Runs kcc once over the files, against the Keycloak reachable as `keycloak:8080` on the network.
    ///
    /// @param network     the network the Keycloak under test is on, as `keycloak`
    /// @param files       realm files; their names must differ, kcc reads them in the order of its own file listing
    /// @param variables   the values of the `$(env:NAME)` variables the files use
    /// @param remoteState whether kcc deletes what it created earlier and the files no longer name
    public static Run run(
            Network network,
            List<Path> files,
            Map<String, String> variables,
            RemoteState remoteState) {
        try (var container = new GenericContainer<>(digestReference()).withNetwork(network)
                .withCreateContainerCmdModifier(command -> command.withEntrypoint("/bin/sh", "-c",
                        "java $JAVA_OPTS -jar /app/keycloak-config-cli.jar; echo " + EXIT_MARKER + "$?"))
                .withEnv("KEYCLOAK_URL", "http://keycloak:8080").withEnv("KEYCLOAK_USER", "admin")
                .withEnv("KEYCLOAK_PASSWORD", "admin").withEnv("IMPORT_FILES_LOCATIONS", "/config/*.yaml")
                .withEnv("IMPORT_REMOTESTATE_ENABLED", String.valueOf(remoteState == RemoteState.ON))
                .withEnv("IMPORT_CACHE_ENABLED", "false").withEnv("IMPORT_VARSUBSTITUTION_ENABLED", "true")
                .withEnv(variables)
                .withStartupCheckStrategy(new OneShotStartupCheckStrategy().withTimeout(Duration.ofMinutes(5)))) {
            for (var file : files) {
                container.withCopyFileToContainer(MountableFile.forHostPath(file, 0644),
                        "/config/" + file.getFileName());
            }
            container.start();
            var logs = container.getLogs();
            var exitMarkerAt = logs.lastIndexOf(EXIT_MARKER);
            if (exitMarkerAt < 0) {
                throw new IllegalStateException("kcc printed no exit marker: " + logs);
            }
            return new Run(Long.parseLong(logs.substring(exitMarkerAt + EXIT_MARKER.length()).strip()), logs);
        }
    }

    /// [#IMAGE] without its tag, the form Testcontainers accepts: it rejects `name:tag@sha256:…` as an invalid
    /// repository name.
    public static String digestReference() {
        return IMAGE.replaceFirst(":[^@/:]+@", "@");
    }
}
