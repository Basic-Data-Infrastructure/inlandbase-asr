package org.bdinetwork.archunit;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Keeps this module's [SecurityHygieneRules] byte-identical to the `asr-service` copy, the source: the modules build
/// standalone and share no test artifact, so the rules live once per module.
class SharedArchRulesSourceTest {

    private static final Path RULES = Path.of("org/bdinetwork/archunit/SecurityHygieneRules.java");

    @Test
    void securityHygieneRules_isByteForByteTheAsrServiceCopy() throws IOException {
        assertThat(Files.readString(Path.of("src/test/java").resolve(RULES)))
                .as("SecurityHygieneRules differs from asr-service's copy — edit it there and copy it here")
                .isEqualTo(Files.readString(Path.of("../asr-service/src/test/java").resolve(RULES)));
    }
}
