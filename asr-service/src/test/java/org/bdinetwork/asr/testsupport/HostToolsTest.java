package org.bdinetwork.asr.testsupport;

import java.util.Map;
import java.util.Optional;
import java.util.function.Function;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class HostToolsTest {

    private static final String BASH = "GNU bash, version 5.2";
    private static final String CURL_8 = "curl 8.7.1 (x86_64-apple-darwin) libcurl/8.7.1";
    private static final String PYTHON = "Python 3.12.1";

    @Test
    void allToolsPresent_reportsNoProblem() {
        assertThat(HostTools.problems(versions(Map.of("bash", BASH, "curl", CURL_8, "python3", PYTHON)))).isEmpty();
    }

    @Test
    void missingTool_isNamed() {
        assertThat(HostTools.problems(versions(Map.of("curl", CURL_8, "python3", PYTHON))))
                .containsExactly("bash is missing");
        assertThat(HostTools.problems(versions(Map.of("bash", BASH, "python3", PYTHON))))
                .containsExactly("curl is missing");
        assertThat(HostTools.problems(versions(Map.of("bash", BASH, "curl", CURL_8))))
                .containsExactly("python3 is missing");
    }

    @Test
    void curlBelow755_isNamedWithItsVersion() {
        assertThat(
                HostTools.problems(versions(Map.of("bash", BASH, "curl", "curl 7.54.0 (x86_64)", "python3", PYTHON))))
                .singleElement().asString().contains("curl 7.55 or later").contains("7.54.0");
    }

    @Test
    void curl755_isEnough() {
        assertThat(
                HostTools.problems(versions(Map.of("bash", BASH, "curl", "curl 7.55.0 (x86_64)", "python3", PYTHON))))
                .isEmpty();
    }

    /// A version lookup over the given first lines; a tool absent from the map did not run.
    private static Function<String, Optional<String>> versions(Map<String, String> firstLines) {
        return tool -> Optional.ofNullable(firstLines.get(tool));
    }
}
