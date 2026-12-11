package org.bdinetwork.asr.onboarding.entity;

import java.util.Locale;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins [OnboardingRequest#languageTag] and [OnboardingRequest#preferredLocale] (COMP-583): the single home every
/// locale-derivation site builds its own fallback ladder on. Pure unit test — no JPA bootstrap, the entity is exercised
/// as a POJO.
class OnboardingRequestLocaleTest {

    @Test
    void languageTag_unset_isEmpty() {
        var request = new OnboardingRequest();

        assertThat(request.languageTag()).isEmpty();
        assertThat(request.preferredLocale()).isEmpty();
    }

    @Test
    void languageTag_set_returnsTheRawTag() {
        var request = new OnboardingRequest();
        request.applicantLocale = "nl";

        assertThat(request.languageTag()).contains("nl");
    }

    @Test
    void preferredLocale_wellFormedTag_parsesIt() {
        var request = new OnboardingRequest();
        request.applicantLocale = "nl";

        assertThat(request.preferredLocale()).contains(Locale.forLanguageTag("nl"));
    }

    /// `Locale.forLanguageTag` never throws on a malformed tag; it silently drops the unparseable subtags instead
    /// (here: "trq-XX" has no valid ISO 639 language subtag, so it parses to the root locale). This pins that a
    /// malformed stored value never makes the accessor itself throw.
    @Test
    void preferredLocale_malformedTag_parsesWithoutThrowing() {
        var request = new OnboardingRequest();
        request.applicantLocale = "trq-XX";

        assertThat(request.preferredLocale()).contains(Locale.forLanguageTag("trq-XX"));
    }
}
