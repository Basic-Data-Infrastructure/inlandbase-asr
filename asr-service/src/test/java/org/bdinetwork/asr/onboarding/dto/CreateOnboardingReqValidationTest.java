package org.bdinetwork.asr.onboarding.dto;

import java.util.List;

import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.groups.Default;

import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.onboarding.AdminIntakeChecks;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.asr.error.ViolationMessages.APPLICANT_NAME_NOT_BLANK;

/// Pins where the applicant name is required. Anonymous intake carries no name, so the `Default` group must accept a
/// request without one; the admin and bulk intake paths validate under `AdminIntakeChecks` too, and there a missing or
/// blank name is rejected with the `applicantName` not-blank key.
class CreateOnboardingReqValidationTest {

    private static final Validator VALIDATOR = Validation.buildDefaultValidatorFactory().getValidator();

    private static CreateOnboardingReq requestNamed(@Nullable String applicantName) {
        return CreateOnboardingReq
                .builder("Acme BV", List.of(IdentifierUri.of("urn:iso6523:0106:68750110")), applicantName)
                .build();
    }

    @Test
    void validateDefault_nullName_noViolation() {
        assertThat(VALIDATOR.validate(requestNamed(null), Default.class)).isEmpty();
    }

    @Test
    void validateAdminIntake_nullName_failsWithNotBlankKey() {
        var violations = VALIDATOR.validate(requestNamed(null), Default.class, AdminIntakeChecks.class);

        assertThat(violations).singleElement().satisfies(v -> {
            assertThat(v.getPropertyPath()).hasToString("applicantName");
            assertThat(v.getMessageTemplate()).isEqualTo(APPLICANT_NAME_NOT_BLANK);
        });
    }

    @Test
    void validateAdminIntake_blankName_failsWithNotBlankKey() {
        var violations = VALIDATOR.validate(requestNamed("  "), Default.class, AdminIntakeChecks.class);

        assertThat(violations).singleElement().satisfies(v -> {
            assertThat(v.getPropertyPath()).hasToString("applicantName");
            assertThat(v.getMessageTemplate()).isEqualTo(APPLICANT_NAME_NOT_BLANK);
        });
    }
}
