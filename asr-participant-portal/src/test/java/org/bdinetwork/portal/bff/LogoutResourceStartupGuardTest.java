package org.bdinetwork.portal.bff;

import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * RP-initiated logout refuses to start without a realm URL to address.
 *
 * @apiNote constructed directly rather than through a {@code @TestProfile}, because a profile that
 *          triggers this guard fails the whole application boot and takes every test in the class
 *          with it — the failure is the assertion, so it has to be catchable.
 */
class LogoutResourceStartupGuardTest {

    private static LogoutResource build(boolean rpInitiated, Optional<String> authServerUrl) {
        return new LogoutResource(TestPortalConfig.defaults().withRpInitiated(rpInitiated), authServerUrl,
                "asr-frontend",
                Optional.empty(),
                List.of());
    }

    @ParameterizedTest(name = "[{index}] {0}")
    @DisplayName("a realm URL with no host left after stripping fails the boot rather than building a hostless URI")
    @ValueSource(strings = { "", "   ", "/", "//" })
    void construct_whenRpInitiatedAndUrlIsDegenerate_throws(String configured) {
        assertThatThrownBy(() -> build(true, Optional.of(configured)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("end_session");
    }

    @Test
    @DisplayName("an absent realm URL fails the boot too")
    void construct_whenRpInitiatedAndNoUrl_throws() {
        assertThatThrownBy(() -> build(true, Optional.empty())).isInstanceOf(IllegalStateException.class);
    }

    @Test
    @DisplayName("the same degenerate config starts fine when RP-initiated logout is off")
    void construct_whenNotRpInitiated_toleratesADegenerateUrl() {
        assertThatCode(() -> build(false, Optional.of("/"))).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("a trailing-slash realm URL satisfies the guard")
    void construct_whenRpInitiatedAndUrlEndsInASlash_startsCleanly() {
        assertThat(build(true, Optional.of("https://id.example.test/realms/asr-participant/"))).isNotNull();
    }
}
