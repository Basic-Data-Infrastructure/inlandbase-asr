package nl.ctn.asr.onboarding.validation;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;

import org.jspecify.annotations.Nullable;

import nl.ctn.asr.onboarding.BrisCourtCodes;

/// A validator that accepts a Registergericht the [BrisCourtCodes] table resolves to a BRIS court code, the code the
/// EUID carries as its court segment. A null or blank value passes, leaving presence to `@NotBlank`.
public class ResolvableRegisterCourtValidator implements ConstraintValidator<ResolvableRegisterCourt, String> {

    @Override
    public boolean isValid(@Nullable String value, ConstraintValidatorContext context) {
        return value == null || value.isBlank() || BrisCourtCodes.codeFor(value).isPresent();
    }
}
