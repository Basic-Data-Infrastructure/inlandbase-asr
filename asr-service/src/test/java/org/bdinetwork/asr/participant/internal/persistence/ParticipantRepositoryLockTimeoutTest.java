package org.bdinetwork.asr.participant.internal.persistence;

import java.time.Duration;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Pins that an `asr.participant.lock-timeout` Postgres would not enforce stops the application at startup: zero means
/// "no limit" to Postgres, which is the unbounded wait the setting exists to prevent, and a negative value or one above
/// `lock_timeout`'s maximum (2147483647 ms) fails every lock.
class ParticipantRepositoryLockTimeoutTest {

    @ParameterizedTest
    @ValueSource(strings = { "PT0S", "PT0.0005S", "PT-1S", "PT720H" })
    @DisplayName("a lock timeout under 1 ms or above Postgres's maximum is refused")
    void lockTimeoutOutsidePostgresRange_isRefused(String timeout) {
        var repository = new ParticipantRepository();
        repository.lockTimeout = Duration.parse(timeout);

        assertThatThrownBy(repository::requireEnforceableLockTimeout).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("asr.participant.lock-timeout");
    }

    @ParameterizedTest
    @ValueSource(strings = { "PT0.001S", "PT10S", "PT596H31M23.647S" })
    @DisplayName("a lock timeout from 1 ms up to Postgres's maximum is accepted")
    void lockTimeoutInsidePostgresRange_isAccepted(String timeout) {
        var repository = new ParticipantRepository();
        repository.lockTimeout = Duration.parse(timeout);

        assertThatCode(repository::requireEnforceableLockTimeout).doesNotThrowAnyException();
    }
}
