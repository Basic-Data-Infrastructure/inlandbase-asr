package org.bdinetwork.asr.onboarding;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain-JUnit (no Quarkus) proof that per-field intake options are optional on the [OnboardingProvider] SPI: a
/// provider written before options existed keeps compiling and offers none. The nested provider below implements only
/// the three original methods, so this class compiling at all is half the proof.
class OnboardingProviderOptionsTest {

    @Test
    @DisplayName("a provider that overrides nothing offer no field options")
    void fieldOptions_notOverridden_isEmpty() {
        assertThat(new ProviderWithoutOptions().fieldOptions()).isEmpty();
    }

    /// A provider that predates [OnboardingProvider#fieldOptions]: it implements the SPI without mentioning options.
    private static final class ProviderWithoutOptions implements OnboardingProvider {

        @Override
        public boolean supports(String countryCode) {
            return "NL".equals(countryCode);
        }

        @Override
        public String entryUrl() {
            return "/register/nl";
        }

        @Override
        public String editUrl() {
            return "/my-requests/apply";
        }
    }
}
