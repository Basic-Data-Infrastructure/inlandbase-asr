package nl.ctn.asr.onboarding.validation;

import java.lang.annotation.Retention;
import java.lang.annotation.Target;

import jakarta.validation.Constraint;
import jakarta.validation.Payload;

import static java.lang.annotation.ElementType.ANNOTATION_TYPE;
import static java.lang.annotation.ElementType.FIELD;
import static java.lang.annotation.ElementType.METHOD;
import static java.lang.annotation.ElementType.PARAMETER;
import static java.lang.annotation.ElementType.RECORD_COMPONENT;
import static java.lang.annotation.RetentionPolicy.RUNTIME;
import static org.bdinetwork.asr.error.ViolationMessages.ENTERPRISE_NUMBER_CHECKSUM;

/// The annotated string must be a valid Belgian Enterprise Number (KBO/BCE) that passes the modulo 97 check.
///
/// @see EnterpriseNumberValidator
@Target({ FIELD, METHOD, PARAMETER, ANNOTATION_TYPE, RECORD_COMPONENT })
@Retention(RUNTIME)
@Constraint(validatedBy = EnterpriseNumberValidator.class)
public @interface EnterpriseNumber {
    String message() default ENTERPRISE_NUMBER_CHECKSUM;

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};
}
