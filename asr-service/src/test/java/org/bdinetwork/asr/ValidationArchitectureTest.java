package org.bdinetwork.asr;

import java.util.Locale;
import java.util.Optional;
import java.util.ResourceBundle;

import jakarta.validation.Constraint;

import org.bdinetwork.asr.testsupport.NotCoreTestFixtures;

import com.tngtech.archunit.core.domain.JavaAnnotation;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaField;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;

/// Every Bean Validation constraint a request DTO declares publishes an i18n key in the project's own namespace.
///
/// A constraint's `message` is both the key and the prose: [org.bdinetwork.asr.error.ViolationError] strips the braces
/// and publishes what is left to the client as `errors[].key`. Left at its Jakarta default that key reads
/// `jakarta.validation.constraints.NotBlank.message` — a name the validation API owns, not us — and written as literal
/// prose (`message = "must be 8 digits"`) the sentence itself becomes the key, which no client can translate off and
/// which changes whenever the wording is edited. Both are easy to reintroduce one annotation at a time, hence this rule
/// rather than a review convention.
///
/// Constraints on record components reach the generated field, which is what this walks. A constraint nested in a type
/// argument (`List<@NotNull Foo>`) is a type-use annotation and is not visible here.
@AnalyzeClasses(packages = { "org.bdinetwork", "nl.ctn" }, importOptions = { ImportOption.DoNotIncludeTests.class,
        NotCoreTestFixtures.class })
public class ValidationArchitectureTest {

    private static final ResourceBundle BUNDLE = ResourceBundle.getBundle("ValidationMessages", Locale.ROOT);

    @ArchTest
    static final ArchRule constraints_must_carry_a_project_owned_message_key = classes()
            .should(new ArchCondition<JavaClass>("declare a project-owned message key on every validation constraint") {
                @Override
                public void check(JavaClass item, ConditionEvents events) {
                    for (JavaField field : item.getFields()) {
                        field.getAnnotations().stream().filter(ValidationArchitectureTest::isConstraint)
                                .forEach(constraint -> checkMessage(field, constraint, events));
                    }
                }
            });

    private static void checkMessage(JavaField field, JavaAnnotation<?> constraint, ConditionEvents events) {
        var where = "@" + constraint.getRawType().getSimpleName() + " on " + field.getFullName();
        var message = effectiveMessage(constraint);

        if (!message.startsWith("{") || !message.endsWith("}")) {
            events.add(SimpleConditionEvent.violated(field,
                    where + " has literal prose as its message (\"" + message
                            + "\"), which publishes that sentence as the i18n key; use a"
                            + " ViolationMessages constant instead"));
            return;
        }

        var key = message.substring(1, message.length() - 1);
        if (key.startsWith("jakarta.")) {
            events.add(SimpleConditionEvent.violated(field, where + " leaves the Jakarta default message key (" + key
                    + "); declare message = <a ViolationMessages constant>"));
            return;
        }
        if (!BUNDLE.containsKey(key)) {
            events.add(SimpleConditionEvent.violated(field,
                    where + " uses key " + key + ", which has no entry in ValidationMessages.properties"));
        }
    }

    /// The message the constraint actually publishes: the value declared at the annotation, or — when the annotation
    /// leaves it off, as a custom constraint carrying its own default is meant to — that annotation type's default.
    private static String effectiveMessage(JavaAnnotation<?> constraint) {
        Optional<Object> declared = constraint.get("message");
        if (declared.isPresent()) {
            return (String) declared.get();
        }
        try {
            return (String) constraint.getRawType().reflect().getMethod("message").getDefaultValue();
        } catch (NoSuchMethodException notAConstraint) {
            throw new AssertionError(constraint.getRawType().getName() + " is a @Constraint without message()",
                    notAConstraint);
        }
    }

    private static boolean isConstraint(JavaAnnotation<?> annotation) {
        return annotation.getRawType().reflect().isAnnotationPresent(Constraint.class);
    }
}
