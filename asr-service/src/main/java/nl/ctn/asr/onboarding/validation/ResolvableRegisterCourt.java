package nl.ctn.asr.onboarding.validation;

import java.lang.annotation.Documented;
import java.lang.annotation.Retention;
import java.lang.annotation.Target;

import jakarta.validation.Constraint;
import jakarta.validation.Payload;

import static java.lang.annotation.ElementType.FIELD;
import static java.lang.annotation.ElementType.PARAMETER;
import static java.lang.annotation.ElementType.RECORD_COMPONENT;
import static java.lang.annotation.RetentionPolicy.RUNTIME;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_COURT_UNRESOLVABLE;

/// The annotated string must name a Registergericht present in the shared court-code table, so it resolves to a
/// BRIS/EUID court code.
///
/// @apiNote An unmapped but non-blank Registergericht would otherwise mint an EUID with an empty court segment
///          (`DE.<type><number>`). The bulk-import row mapper rejects unknown courts the same way.
/// @implNote A null or blank value passes, leaving presence to `@NotNull` and `@NotBlank`, so a missing Registergericht
///           is reported as a presence violation rather than an unresolvable court.
@Documented
@Constraint(validatedBy = ResolvableRegisterCourtValidator.class)
@Target({ FIELD, PARAMETER, RECORD_COMPONENT })
@Retention(RUNTIME)
public @interface ResolvableRegisterCourt {
    String message() default REGISTER_COURT_UNRESOLVABLE;

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};
}
