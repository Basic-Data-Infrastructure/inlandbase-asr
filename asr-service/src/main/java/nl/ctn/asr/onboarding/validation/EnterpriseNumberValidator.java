package nl.ctn.asr.onboarding.validation;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;

import org.bdinetwork.asr.onboarding.CheckDigitValidator;
import org.jspecify.annotations.Nullable;

/// Validates that a string is a valid Belgian Enterprise Number (KBO/BCE) using the modulo 97 check.
public class EnterpriseNumberValidator implements ConstraintValidator<EnterpriseNumber, String> {

    @Override
    public boolean isValid(@Nullable String value, @Nullable ConstraintValidatorContext context) {
        if (value == null || value.isEmpty()) {
            return true;
        }

        // The enterprise number can be dotted (0123.456.789) or bare (0123456789).
        var normalized = value.replace(".", "");

        if (!normalized.matches("[01]\\d{9}")) {
            // Let @Pattern handle the shape error.
            return true;
        }

        return CheckDigitValidator.isValidEnterpriseNumber(value);
    }
}
