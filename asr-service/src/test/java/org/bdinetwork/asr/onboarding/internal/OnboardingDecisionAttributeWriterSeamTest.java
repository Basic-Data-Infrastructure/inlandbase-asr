package org.bdinetwork.asr.onboarding.internal;

import java.lang.reflect.Modifier;
import java.util.Arrays;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The seam the lifecycle verbs open and fill decision rows through. Stated as a test because the alternative —
/// [OnboardingTransitionsImpl] holding the concrete [OnboardingDecisionAttributeWriterImpl] to reach a package-private
/// method on it — compiles just as happily, so nothing but an assertion keeps the dependency pointed at the interface.
class OnboardingDecisionAttributeWriterSeamTest {

    @Test
    void transitions_dependOnTheWriterInterface_notItsImplementation() {
        var parameters = Arrays.stream(OnboardingTransitionsImpl.class.getDeclaredConstructors()).flatMap(
                constructor -> Arrays.stream(constructor.getParameterTypes())).toList();

        assertThat(parameters).contains(OnboardingDecisionAttributeWriter.class);
        assertThat(parameters).doesNotContain(OnboardingDecisionAttributeWriterImpl.class);
    }

    /// Package-private on purpose: opening or filling a decision row is reachable from the lifecycle verbs that own it
    /// and from nowhere else.
    @Test
    void theWriter_isVisibleToThisPackageAlone() {
        assertThat(Modifier.isPublic(OnboardingDecisionAttributeWriter.class.getModifiers())).isFalse();
    }

    @Test
    void theImplementation_implementsTheWriter() {
        assertThat(OnboardingDecisionAttributeWriter.class)
                .isAssignableFrom(OnboardingDecisionAttributeWriterImpl.class);
    }
}
