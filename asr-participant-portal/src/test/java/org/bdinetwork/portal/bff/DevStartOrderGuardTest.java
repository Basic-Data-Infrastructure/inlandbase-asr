package org.bdinetwork.portal.bff;

import java.util.concurrent.atomic.AtomicBoolean;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.arc.profile.IfBuildProfile;

class DevStartOrderGuardTest {

    @BeforeEach
    @AfterEach
    void forgetEarlierStarts() {
        System.clearProperty(DevStartOrderGuard.CHECKED_PROPERTY);
    }

    @Test
    @DisplayName("no Mailpit reachable fails the start, naming the rule and the reason")
    void verify_whenMailpitUnreachable_throwsNamingStartOrder() {
        assertThatThrownBy(() -> DevStartOrderGuard.verify(() -> false, () -> {
        }))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("start asr-service first")
                .hasMessageContaining("Compose network");
    }

    @Test
    @DisplayName("no Mailpit reachable ends the process, since a dev-mode startup exception does not")
    void verify_whenMailpitUnreachable_exitsTheProcess() {
        var exited = new AtomicBoolean();

        assertThatThrownBy(() -> DevStartOrderGuard.verify(() -> false, () -> exited.set(true)))
                .isInstanceOf(IllegalStateException.class);

        assertThat(exited).isTrue();
    }

    @Test
    @DisplayName("no Mailpit on a live-reload start only warns, so a code edit does not kill the portal")
    void verify_whenMailpitUnreachableOnReload_warnsInsteadOfExiting() {
        DevStartOrderGuard.verify(() -> true, () -> {
        });
        var exited = new AtomicBoolean();

        assertThatCode(() -> DevStartOrderGuard.verify(() -> false, () -> exited.set(true)))
                .doesNotThrowAnyException();

        assertThat(exited).isFalse();
    }

    @Test
    @DisplayName("a reachable Mailpit lets the portal start")
    void verify_whenMailpitReachable_passes() {
        assertThatCode(() -> DevStartOrderGuard.verify(() -> true, () -> {
            throw new AssertionError("must not exit");
        })).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("the guard is built under the dev profile only, never in tests")
    void guard_isDevProfileOnly() {
        var profile = DevStartOrderGuard.class.getAnnotation(IfBuildProfile.class);

        assertThat(profile).as("@IfBuildProfile on the guard").isNotNull();
        assertThat(profile.value()).isEqualTo("dev");
    }
}
