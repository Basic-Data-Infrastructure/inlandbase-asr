package org.bdinetwork.asr.testsupport;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.function.Function;
import java.util.regex.Pattern;

/// Checks that the host tools the Keycloak shell scripts need are installed, so a test that runs a script fails with
/// the name of the missing tool instead of a script error inside an assertion message.
public final class HostTools {

    private static final int MIN_CURL_MAJOR = 7;
    private static final int MIN_CURL_MINOR = 55;
    private static final Pattern CURL_VERSION = Pattern.compile("^curl (\\d+)\\.(\\d+)");

    private HostTools() {
    }

    /// Fails unless `bash`, `curl` 7.55 or later, and `python3` run on this host.
    ///
    /// @throws AssertionError naming every tool that is missing or too old
    public static void requireScriptTools() {
        var problems = problems(HostTools::firstVersionLine);
        if (!problems.isEmpty()) {
            throw new AssertionError("The Keycloak script tests need host tools: " + String.join("; ", problems));
        }
    }

    /// Returns what is wrong with the tools, given each one's first `--version` output line.
    ///
    /// @param firstVersionLine maps a tool's name to the first line of its `--version` output; empty when the tool could
    ///                         not be run
    /// @return one sentence per missing or too-old tool; empty when all three are usable
    static List<String> problems(Function<String, Optional<String>> firstVersionLine) {
        var problems = new ArrayList<String>();
        for (var tool : List.of("bash", "python3")) {
            if (firstVersionLine.apply(tool).isEmpty()) {
                problems.add(tool + " is missing");
            }
        }
        firstVersionLine.apply("curl").ifPresentOrElse(versionLine -> {
            if (!isSupportedCurl(versionLine)) {
                problems.add("curl %d.%d or later is required, found: %s".formatted(MIN_CURL_MAJOR, MIN_CURL_MINOR,
                        versionLine));
            }
        }, () -> problems.add("curl is missing"));
        return problems;
    }

    private static boolean isSupportedCurl(String versionLine) {
        var matcher = CURL_VERSION.matcher(versionLine);
        if (!matcher.find()) {
            return false;
        }
        int major = Integer.parseInt(matcher.group(1));
        int minor = Integer.parseInt(matcher.group(2));
        return major > MIN_CURL_MAJOR || (major == MIN_CURL_MAJOR && minor >= MIN_CURL_MINOR);
    }

    private static Optional<String> firstVersionLine(String tool) {
        try {
            var process = new ProcessBuilder(tool, "--version").redirectErrorStream(true).start();
            var output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            if (process.waitFor() != 0) {
                return Optional.empty();
            }
            return Optional.of(output.lines().findFirst().orElse(""));
        } catch (IOException e) {
            return Optional.empty();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new AssertionError("Interrupted while checking " + tool, e);
        }
    }
}
