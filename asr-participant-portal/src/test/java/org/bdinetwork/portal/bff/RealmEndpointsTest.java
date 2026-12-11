package org.bdinetwork.portal.bff;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The joining rule {@link MeResource} and {@link LogoutResource} share.
 *
 * @apiNote proven here as plain string logic. A {@code @TestProfile} carries one config value per
 *          class, so covering these shapes through the wiring would cost a JVM restart each.
 */
class RealmEndpointsTest {

    private static final String PATH = "/protocol/openid-connect/token";

    @ParameterizedTest(name = "[{index}] {0}")
    @DisplayName("joins on exactly one slash, whatever the realm URL ends with")
    @CsvSource({
            "https://id.example.test/realms/asr-participant,   https://id.example.test/realms/asr-participant",
            "https://id.example.test/realms/asr-participant/,  https://id.example.test/realms/asr-participant",
            "https://id.example.test/realms/asr-participant//, https://id.example.test/realms/asr-participant",
            "'  https://id.example.test/realms/asr-participant  ', https://id.example.test/realms/asr-participant",
            "http://localhost:8888/realms/asr-participant,     http://localhost:8888/realms/asr-participant",
    })
    void append_whenUrlEndsInSlashes_joinsOnASingleSlash(String configured, String expectedBase) {
        assertThat(RealmEndpoints.append(configured, PATH)).contains(expectedBase + PATH);
    }

    @ParameterizedTest(name = "[{index}] degenerate {0}")
    @DisplayName("yields nothing at all rather than a hostless URL")
    @ValueSource(strings = { "", "   ", "/", "//", "   /   " })
    void append_whenUrlIsDegenerate_returnsEmpty(String configured) {
        assertThat(RealmEndpoints.append(configured, PATH)).isEmpty();
    }

    @Test
    @DisplayName("a path missing its leading slash is refused rather than spliced onto the realm name")
    void append_whenPathHasNoLeadingSlash_throws() {
        assertThatThrownBy(() -> RealmEndpoints.append("https://id.example.test/realms/asr-participant", "protocol"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("must start with");
    }
}
