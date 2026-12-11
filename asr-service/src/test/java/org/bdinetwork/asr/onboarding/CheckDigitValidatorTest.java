package org.bdinetwork.asr.onboarding;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class CheckDigitValidatorTest {

    @Test
    void isValidEnterpriseNumber() {
        assertThat(CheckDigitValidator.isValidEnterpriseNumber(null)).isFalse();
        assertThat(CheckDigitValidator.isValidEnterpriseNumber("")).isFalse();
        assertThat(CheckDigitValidator.isValidEnterpriseNumber("123")).isFalse();

        // Valid Belgian Enterprise Numbers (KBO/BCE)
        assertThat(CheckDigitValidator.isValidEnterpriseNumber("0721456702")).isTrue();
        assertThat(CheckDigitValidator.isValidEnterpriseNumber("0721.456.702")).isTrue();
        assertThat(CheckDigitValidator.isValidEnterpriseNumber("0722456790")).isTrue();
        assertThat(CheckDigitValidator.isValidEnterpriseNumber("0439291125")).isTrue();

        // Invalid Belgian Enterprise Numbers
        assertThat(CheckDigitValidator.isValidEnterpriseNumber("0721456701")).isFalse();
        assertThat(CheckDigitValidator.isValidEnterpriseNumber("0721.456.701")).isFalse();
        assertThat(CheckDigitValidator.isValidEnterpriseNumber("0722456796")).isFalse();
    }
}
