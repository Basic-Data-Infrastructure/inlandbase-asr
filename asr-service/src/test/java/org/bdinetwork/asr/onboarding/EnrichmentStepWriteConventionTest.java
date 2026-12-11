package org.bdinetwork.asr.onboarding;

import java.lang.reflect.Method;
import java.util.List;

import org.bdinetwork.asr.common.EnrichmentFact;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.Test;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaModifier;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;

import static org.assertj.core.api.Assertions.assertThat;

/// COMP-308 (successor of the COMP-292 apply-convention test): [EnrichmentStep#write(List, OnboardingRequest)] is a
/// `default` no-op — so a facts-only test spy needs no override — and the fixpoint loop's progress signal is "the guard
/// let a fact survive", not "something was persisted". Together those open a silent-data-loss trap: a **production**
/// step that emits facts every pass but forgot to override `write` would derive, clear the guard, report OK and persist
/// nothing, spinning to the pass cap with no failure. Now that write-back lives on the atomic step (COMP-308), this
/// convention slams that trap shut at the new granularity — every production [EnrichmentStep] must override `write` —
/// while keeping the `default` on the SPI.
///
/// It scans **main sources only** (ArchUnit [ImportOption.DoNotIncludeTests]), so the legitimate default-using test
/// spies are out of scope. "Overrides" is decided precisely: the resolved `write` method's declaring class must not be
/// the SPI interface itself.
class EnrichmentStepWriteConventionTest {

    @Test
    void everyProductionStepOverridesWrite() {
        var production = productionSteps();
        assertThat(production).as("the main-source scan must find the production EnrichmentStep implementations")
                .isNotEmpty();
        assertThat(production).allSatisfy(step -> assertThat(overridesWrite(step))
                .as("%s emits facts but must override write(...): the SPI default no-op would persist nothing while the"
                        + " loop reports OK (COMP-308/COMP-292 silent-loss trap)", step.getSimpleName())
                .isTrue());
    }

    /// Guards the guard: proves the override detection actually flags a step that leans on the default no-op, so
    /// [#everyProductionStepOverridesWrite] cannot pass vacuously through a broken predicate. [DefaultWriteStep] is a
    /// local probe fed straight to the predicate — never on the main-source scan path.
    @Test
    void detectionFlagsAStepThatKeepsTheDefaultWrite() {
        assertThat(overridesWrite(DefaultWriteStep.class)).isFalse();
    }

    /// The concrete [EnrichmentStep] implementations in **main** sources — the production atoms — across the relocated
    /// `org.bdinetwork.marketplace.asr.onboarding` atoms (COMP-304) and the `nl.ctn.asr.onboarding` assemblies, with the
    /// test spies (a different output location) excluded by [ImportOption].
    private static List<Class<?>> productionSteps() {
        return new ClassFileImporter().withImportOption(new ImportOption.DoNotIncludeTests())
                .importPackages("org.bdinetwork.marketplace.asr.onboarding", "nl.ctn.asr.onboarding").stream()
                .filter(javaClass -> javaClass.isAssignableTo(EnrichmentStep.class))
                .filter(javaClass -> !javaClass.isInterface())
                .filter(javaClass -> !javaClass.getModifiers().contains(JavaModifier.ABSTRACT)).map(JavaClass::reflect)
                .toList();
    }

    /// Whether `step` resolves its own `write` rather than inheriting the SPI default: true when the resolved method's
    /// declaring class is not the [EnrichmentStep] interface.
    private static boolean overridesWrite(Class<?> step) {
        try {
            Method write = step.getMethod("write", List.class, OnboardingRequest.class);
            return !write.getDeclaringClass().equals(EnrichmentStep.class);
        } catch (NoSuchMethodException impossible) {
            throw new AssertionError(step + " does not expose write(List, OnboardingRequest)", impossible);
        }
    }

    /// A throwaway step that emits a fact yet keeps the SPI's default no-op `write` — the exact regression the
    /// convention must catch. Fed only to [#overridesWrite] directly, never discovered by the scan.
    private static final class DefaultWriteStep implements EnrichmentStep<EnrichmentFact> {

        @Override
        public String getName() {
            return "DefaultWriteStep";
        }

        @Override
        public EnrichmentResult<EnrichmentFact> enrich(EnrichmentView request) {
            return EnrichmentResult.empty();
        }
    }
}
