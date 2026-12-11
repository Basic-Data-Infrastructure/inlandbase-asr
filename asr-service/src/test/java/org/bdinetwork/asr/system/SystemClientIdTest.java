package org.bdinetwork.asr.system;

import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

/// Tests [SystemClientId]'s rendering and parsing of the `"system-<uuid>"` client id.
class SystemClientIdTest {

    @Test
    @DisplayName("of(uuid), renders as system- prefix plus the uuid")
    void of_rendersPrefixPlusUuid() {
        var systemId = UUID.randomUUID();

        assertThat(SystemClientId.of(systemId).toString()).isEqualTo("system-" + systemId);
    }

    @Test
    @DisplayName("parse, round-trips a value produced by of/toString")
    void parse_roundTripsOwnRendering() {
        var systemId = UUID.randomUUID();

        var parsed = SystemClientId.parse(SystemClientId.of(systemId).toString());

        assertThat(parsed.systemId()).isEqualTo(systemId);
    }

    @Test
    @DisplayName("parse, missing the system- prefix, throws IllegalArgumentException")
    void parse_missingPrefix_throwsIllegalArgumentException() {
        assertThatIllegalArgumentException().isThrownBy(() -> SystemClientId.parse(UUID.randomUUID().toString()));
    }

    @Test
    @DisplayName("parse, non-uuid remainder after the prefix, throws IllegalArgumentException")
    void parse_nonUuidRemainder_throwsIllegalArgumentException() {
        assertThatIllegalArgumentException().isThrownBy(() -> SystemClientId.parse("system-not-a-uuid"));
    }

    @Test
    @DisplayName("parse, blank value, throws IllegalArgumentException")
    void parse_blank_throwsIllegalArgumentException() {
        assertThatIllegalArgumentException().isThrownBy(() -> SystemClientId.parse("   "));
    }
}
