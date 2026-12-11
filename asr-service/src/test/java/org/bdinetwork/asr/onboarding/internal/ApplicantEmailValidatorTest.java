package org.bdinetwork.asr.onboarding.internal;

import java.util.List;

import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;

import org.bdinetwork.asr.onboarding.ApplicantEmail;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/// Table-driven coverage of the [ApplicantEmail] constraint, presence included, exercised through real Bean Validation:
/// every value yields exactly the one message its fault calls for.
class ApplicantEmailValidatorTest {

    private static final String NOT_BLANK = "{onboarding.validation.applicantEmail.notBlank}";
    private static final String MALFORMED = "{onboarding.validation.applicantEmail.email}";
    private static final String DOMAIN = "{onboarding.validation.applicantEmail.domain}";

    private static final ValidatorFactory FACTORY = Validation.buildDefaultValidatorFactory();
    private static final Validator VALIDATOR = FACTORY.getValidator();

    @AfterAll
    static void closeFactory() {
        FACTORY.close();
    }

    @ParameterizedTest
    @ValueSource(strings = { "name@organisation", "name@organisation.x", "name@organisation.c0m", "name@例え.テスト" })
    void validate_wellFormedAddressWithoutTopLevelDomain_reportsDomainOnly(String email) {
        assertThat(messages(email)).containsExactly(DOMAIN);
    }

    @ParameterizedTest
    @ValueSource(strings = { "name@", "@organisation.com", "nameorganisation.com", "name@@organisation.com",
            "name@-org", "name@org-.com", "name@org..com", "name@org,com", "name@organisation.",
            ".name@organisation.com",
            "na..me@organisation.com", "name @organisation.com", "name@[192.0.2.1]" })
    void validate_malformedAddress_reportsMalformedOnly(String email) {
        assertThat(messages(email)).containsExactly(MALFORMED);
    }

    @Test
    void validate_overlongLocalPart_reportsMalformedOnly() {
        assertThat(messages("a".repeat(65) + "@organisation.com")).containsExactly(MALFORMED);
    }

    @Test
    void validate_overlongDomainLabel_reportsMalformedOnly() {
        assertThat(messages("name@" + "a".repeat(64) + ".com")).containsExactly(MALFORMED);
    }

    @Test
    void validate_longestDomainLabel_isValid() {
        assertThat(messages("name@" + "a".repeat(63) + ".com")).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = { "name@organisation.com", "first.last@sub.organisation.co.uk", "name+tag@organisation.com",
            "name@xn--80ak6aa92e.com", "naïve@bücher.de" })
    void validate_addressWithTopLevelDomain_isValid(String email) {
        assertThat(messages(email)).isEmpty();
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = { "", "   " })
    void validate_absent_reportsNotBlankOnly(@Nullable String email) {
        assertThat(messages(email)).containsExactly(NOT_BLANK);
    }

    private static List<String> messages(@Nullable String email) {
        return VALIDATOR.validate(new ApplicantEmailHolder(email)).stream().map(ConstraintViolation::getMessageTemplate)
                .toList();
    }

    private record ApplicantEmailHolder(@ApplicantEmail @Nullable String value) {
    }
}
