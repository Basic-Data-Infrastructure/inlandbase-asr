package org.bdinetwork.asr.common;

import java.util.Locale;
import java.util.Optional;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class RecipientLocalesTest {

    private Locale jvmDefault;

    @BeforeEach
    void pinNonEnglishJvmDefault() {
        jvmDefault = Locale.getDefault();
        Locale.setDefault(Locale.GERMANY);
    }

    @AfterEach
    void restoreJvmDefault() {
        Locale.setDefault(jvmDefault);
    }

    @Test
    void accountLocale_winsOverIntakeAndCountry() {
        var locale = RecipientLocales.resolve(Optional.of(Locale.ENGLISH), Optional.of(Locale.GERMAN), "NL");

        assertThat(locale).isEqualTo(Locale.ENGLISH);
    }

    @Test
    void intakeLocale_isUsedOnlyWhenTheAccountHasNone() {
        var locale = RecipientLocales.resolve(Optional.empty(), Optional.of(Locale.FRENCH), "NL");

        assertThat(locale).isEqualTo(Locale.FRENCH);
    }

    @Test
    void country_nlIsDutch_deAndAtAreGerman() {
        assertThat(RecipientLocales.resolve(Optional.empty(), Optional.empty(), "NL"))
                .isEqualTo(Locale.forLanguageTag("nl"));
        assertThat(RecipientLocales.resolve(Optional.empty(), Optional.empty(), "DE")).isEqualTo(Locale.GERMAN);
        assertThat(RecipientLocales.resolve(Optional.empty(), Optional.empty(), "at")).isEqualTo(Locale.GERMAN);
    }

    @Test
    void countryWithoutASingleSupportedLanguage_isEnglish_notTheJvmDefault() {
        for (String country : new String[] { "BE", "FR", "CH", "LU", "", null }) {
            assertThat(RecipientLocales.resolve(Optional.empty(), Optional.empty(), country))
                    .as("country %s", country).isEqualTo(Locale.ENGLISH);
        }
    }
}
