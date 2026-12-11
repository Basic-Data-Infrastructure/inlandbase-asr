package nl.ctn.asr.onboarding;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;
import jakarta.validation.constraints.Pattern;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.asr.error.ViolationMessages.ENTERPRISE_NUMBER_SHAPE;
import static org.bdinetwork.asr.error.ViolationMessages.KVK_NUMBER_SHAPE;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_NUMBER_SHAPE;
import static org.bdinetwork.asr.error.ViolationMessages.REGISTER_TYPE_SHAPE;

import nl.ctn.asr.onboarding.be.BeIdentifierRules;
import nl.ctn.asr.onboarding.be.dto.AnonymousBeIntakeReq;
import nl.ctn.asr.onboarding.be.dto.CreateBeOnboardingReq;
import nl.ctn.asr.onboarding.be.dto.EditBeOnboardingReq;
import nl.ctn.asr.onboarding.de.DeIdentifierRules;
import nl.ctn.asr.onboarding.de.dto.AnonymousDeIntakeReq;
import nl.ctn.asr.onboarding.de.dto.CreateDeOnboardingReq;
import nl.ctn.asr.onboarding.de.dto.EditDeOnboardingReq;
import nl.ctn.asr.onboarding.nl.NlIdentifierRules;
import nl.ctn.asr.onboarding.nl.dto.AnonymousNlIntakeReq;
import nl.ctn.asr.onboarding.nl.dto.CreateNlOnboardingReq;
import nl.ctn.asr.onboarding.nl.dto.EditNlOnboardingReq;

/// The anonymous intake, admin create and edit records of a country reject the same malformed identifier with the same
/// message key, and accept the same well-formed one. The shapes are declared once per country in `*IdentifierRules`;
/// this test pins both the observable result and the declaration: every identifier `@Pattern` must spell its regex as
/// the shared constant, so a re-inlined copy turns it red even when it still matches the same inputs.
class CountryIdentifierValidationParityTest {

    private static final Map<String, String> SHARED_PATTERN_BY_SHAPE_MESSAGE = Map.of(
            KVK_NUMBER_SHAPE, NlIdentifierRules.KVK_NUMBER_PATTERN,
            ENTERPRISE_NUMBER_SHAPE, BeIdentifierRules.ENTERPRISE_NUMBER_PATTERN,
            REGISTER_TYPE_SHAPE, DeIdentifierRules.REGISTER_TYPE_PATTERN,
            REGISTER_NUMBER_SHAPE, DeIdentifierRules.REGISTER_NUMBER_PATTERN);

    private static ValidatorFactory factory;
    private static Validator validator;

    @BeforeAll
    static void openFactory() {
        factory = Validation.buildDefaultValidatorFactory();
        validator = factory.getValidator();
    }

    @AfterAll
    static void closeFactory() {
        factory.close();
    }

    static Stream<Arguments> identifierFields() {
        return Stream.of(
                field("kvkNumber", KVK_NUMBER_SHAPE, "1234567", "1234567A", "12345678",
                        AnonymousNlIntakeReq.class, CreateNlOnboardingReq.class, EditNlOnboardingReq.class),
                field("enterpriseNumber", ENTERPRISE_NUMBER_SHAPE, "123456789", "0123-456-749", "0123456749",
                        AnonymousBeIntakeReq.class, CreateBeOnboardingReq.class, EditBeOnboardingReq.class),
                field("enterpriseNumber", ENTERPRISE_NUMBER_SHAPE, "0123.456.78", "0123456789 ", "0123.456.749",
                        AnonymousBeIntakeReq.class, CreateBeOnboardingReq.class, EditBeOnboardingReq.class),
                field("registerType", REGISTER_TYPE_SHAPE, "HRC", "hra", "HRB",
                        AnonymousDeIntakeReq.class, CreateDeOnboardingReq.class, EditDeOnboardingReq.class),
                field("registerNumber", REGISTER_NUMBER_SHAPE, "12a", "", "12345",
                        AnonymousDeIntakeReq.class, CreateDeOnboardingReq.class, EditDeOnboardingReq.class));
    }

    private static Arguments field(
            String property,
            String template,
            String malformed,
            String alsoMalformed,
            String wellFormed,
            Class<?>... records) {
        return Arguments.of(property, template, malformed, alsoMalformed, wellFormed, List.of(records));
    }

    @ParameterizedTest(name = "{0}: {2} / {3} rejected with {1}, {4} accepted, on all records")
    @MethodSource("identifierFields")
    void everyRecordOfTheCountry_judgesTheIdentifierTheSame(
            String property,
            String template,
            String malformed,
            String alsoMalformed,
            String wellFormed,
            List<Class<?>> records) {
        for (Class<?> record : records) {
            for (String bad : List.of(malformed, alsoMalformed)) {
                assertThat(templatesOf(record, property, bad))
                        .describedAs("%s.%s = '%s'", record.getSimpleName(), property, bad)
                        .containsExactly(template);
            }
            assertThat(templatesOf(record, property, wellFormed))
                    .describedAs("%s.%s = '%s'", record.getSimpleName(), property, wellFormed)
                    .isEmpty();
        }
    }

    private static Set<String> templatesOf(Class<?> record, String property, String value) {
        return violations(record, property, value).stream().map(ConstraintViolation::getMessageTemplate)
                .collect(Collectors.toSet());
    }

    @SuppressWarnings("unchecked")
    private static Set<ConstraintViolation<Object>> violations(Class<?> record, String property, String value) {
        return validator.validateValue((Class<Object>) record, property, value);
    }

    @ParameterizedTest(name = "{0} spells every identifier regex as the shared constant")
    @MethodSource("identifierRecords")
    void identifierRecord_usesTheSharedPatternConstant(Class<? extends Record> record, Set<String> shapeMessages) {
        List<Pattern> identifierPatterns = Stream.of(record.getRecordComponents())
                .map(component -> component.getAccessor().getAnnotation(Pattern.class))
                .filter(pattern -> pattern != null && SHARED_PATTERN_BY_SHAPE_MESSAGE.containsKey(pattern.message()))
                .toList();

        assertThat(identifierPatterns).map(Pattern::message)
                .describedAs("%s identifier @Pattern annotations", record.getSimpleName())
                .containsExactlyInAnyOrderElementsOf(shapeMessages);
        for (Pattern pattern : identifierPatterns) {
            assertThat(pattern.regexp())
                    .describedAs("%s regexp for %s", record.getSimpleName(), pattern.message())
                    .isEqualTo(SHARED_PATTERN_BY_SHAPE_MESSAGE.get(pattern.message()));
        }
    }

    static Stream<Arguments> identifierRecords() {
        Set<String> nl = Set.of(KVK_NUMBER_SHAPE);
        Set<String> be = Set.of(ENTERPRISE_NUMBER_SHAPE);
        Set<String> de = Set.of(REGISTER_TYPE_SHAPE, REGISTER_NUMBER_SHAPE);
        return Stream.of(
                Arguments.of(AnonymousNlIntakeReq.class, nl), Arguments.of(CreateNlOnboardingReq.class, nl),
                Arguments.of(EditNlOnboardingReq.class, nl),
                Arguments.of(AnonymousBeIntakeReq.class, be), Arguments.of(CreateBeOnboardingReq.class, be),
                Arguments.of(EditBeOnboardingReq.class, be),
                Arguments.of(AnonymousDeIntakeReq.class, de), Arguments.of(CreateDeOnboardingReq.class, de),
                Arguments.of(EditDeOnboardingReq.class, de));
    }
}
