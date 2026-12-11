package org.bdinetwork.asr.onboarding.internal;

import java.util.Locale;

import org.bdinetwork.asr.onboarding.FakeApplicantAccountProvisioner;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

/// The country step of the mail locale ladder: the address country, else the country the intake stamped.
class ApplicantMailLocaleTest {

    @ParameterizedTest
    @CsvSource({ "NL,nl", "DE,de", "BE,en" })
    void intakeCountryAlone_picksTheCountryLanguage_orEnglishWhenUnsupported(String intakeCountry, String expected) {
        var request = new OnboardingRequest();
        request.intakeCountry = intakeCountry;

        assertThat(ApplicantMail.localeFor(request, new FakeApplicantAccountProvisioner()))
                .isEqualTo(Locale.forLanguageTag(expected));
    }

    @ParameterizedTest
    @CsvSource({ "DE,NL,de", "NL,DE,nl" })
    void addressCountry_beatsIntakeCountry(String countryCode, String intakeCountry, String expected) {
        var request = new OnboardingRequest();
        request.countryCode = countryCode;
        request.intakeCountry = intakeCountry;

        assertThat(ApplicantMail.localeFor(request, new FakeApplicantAccountProvisioner()))
                .isEqualTo(Locale.forLanguageTag(expected));
    }
}
