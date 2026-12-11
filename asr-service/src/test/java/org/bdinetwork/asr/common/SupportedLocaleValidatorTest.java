package org.bdinetwork.asr.common;

import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;

import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/// Table-driven coverage of the [SupportedLocale] constraint through real Bean Validation: a locale is one the portals
/// offer, as the full tag they send or its bare language, and nothing else reaches Keycloak's `locale` attribute.
class SupportedLocaleValidatorTest {

    private static final ValidatorFactory FACTORY = Validation.buildDefaultValidatorFactory();
    private static final Validator VALIDATOR = FACTORY.getValidator();

    @AfterAll
    static void closeFactory() {
        FACTORY.close();
    }

    @ParameterizedTest
    @ValueSource(strings = { "en-GB", "nl-NL", "de-DE", "en", "nl", "de" })
    void validate_supportedTag_isValid(String locale) {
        assertThat(VALIDATOR.validate(new LocaleHolder(locale))).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = { "", " ", "fr", "fr-FR", "en-US", "EN-gb", "nl_NL", "xx", "<script>", "nl-NL " })
    void validate_unsupportedTag_violatesConstraint(String locale) {
        assertThat(VALIDATOR.validate(new LocaleHolder(locale))).singleElement()
                .satisfies(violation -> assertThat(violation.getMessageTemplate())
                        .isEqualTo("{common.validation.locale.supported}"));
    }

    @Test
    void validate_null_isValid_soAnAbsentLocaleStaysAllowed() {
        assertThat(VALIDATOR.validate(new LocaleHolder(null))).isEmpty();
    }

    private record LocaleHolder(@SupportedLocale @Nullable String value) {
    }
}
