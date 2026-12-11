package org.bdinetwork.asr.testsupport;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/// Runs a repository Keycloak shell script with `bash`, after checking that its host tools are installed.
public final class KeycloakScripts {

    private KeycloakScripts() {
    }

    /// The outcome of one script run: its exit code and its combined standard output and error.
    public record ScriptRun(int exitCode, String output) {
    }

    /// Runs the script with the given arguments and environment and waits for it to finish.
    ///
    /// @param script      the script's path relative to the module, as [ModuleFiles#at] resolves it
    /// @param environment variables added to the script's inherited environment
    /// @param arguments   the arguments passed to the script
    /// @return the exit code and output of the run
    /// @throws AssertionError when a host tool the scripts need is missing, before the script starts
    public static ScriptRun run(String script, Map<String, String> environment, List<String> arguments)
            throws IOException, InterruptedException {
        HostTools.requireScriptTools();
        var command = new ArrayList<>(List.of("bash", ModuleFiles.at(script).toString()));
        command.addAll(arguments);
        var process = new ProcessBuilder(command).redirectErrorStream(true);
        process.environment().putAll(environment);
        var running = process.start();
        var output = new String(running.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        return new ScriptRun(running.waitFor(), output);
    }
}
