package org.bdinetwork.asr.error;

import java.lang.reflect.Modifier;
import java.util.Arrays;
import java.util.Locale;
import java.util.ResourceBundle;

import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.constraints.NotBlank;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The project's own violation-message namespace holds together end to end: every template in [ViolationMessages] has
/// prose in `ValidationMessages.properties`, and a constraint declaring one publishes the bare key alongside that prose.
///
/// The bundle entry is the part that silently rots: a template with no entry is not a compile error — Hibernate
/// Validator leaves it unresolved and the literal `{onboarding.validation....}` reaches the client as its message. The
/// first test is the guard against adding a constant and forgetting the prose.
class ViolationMessagesTest {

    private static final ResourceBundle BUNDLE = ResourceBundle.getBundle("ValidationMessages", Locale.ROOT);

    @Test
    void everyTemplate_hasProseInTheBundle() {
        assertThat(templates()).isNotEmpty().allSatisfy(template -> assertThat(BUNDLE.containsKey(bareKey(template)))
                .describedAs("no ValidationMessages.properties entry for %s", template).isTrue());
    }

    @Test
    void constraintDeclaringATemplate_publishesBareKeyAndResolvedMessage() {
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            Validator validator = factory.getValidator();

            var violation = validator.validate(new Blankable("")).iterator().next();
            var error = ConstraintViolationMapper.map(violation);

            assertThat(error.field()).isEqualTo("value");
            assertThat(error.key()).isEqualTo("onboarding.validation.legalName.notBlank");
            assertThat(error.message()).isEqualTo("must not be blank").doesNotContain("{", "}");
        }
    }

    private static String[] templates() {
        return Arrays.stream(ViolationMessages.class.getDeclaredFields())
                .filter(field -> Modifier.isStatic(field.getModifiers()) && field.getType() == String.class)
                .map(field -> {
                    try {
                        return (String) field.get(null);
                    } catch (IllegalAccessException unreachable) {
                        throw new AssertionError(field.getName() + " is public static final", unreachable);
                    }
                }).toArray(String[]::new);
    }

    private static String bareKey(String template) {
        return template.substring(1, template.length() - 1);
    }

    private record Blankable(@NotBlank(message = ViolationMessages.LEGAL_NAME_NOT_BLANK) String value) {
    }
}
