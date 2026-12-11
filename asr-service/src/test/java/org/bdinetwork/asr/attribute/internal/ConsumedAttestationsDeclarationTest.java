package org.bdinetwork.asr.attribute.internal;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.lang.classfile.ClassFile;
import java.lang.classfile.constantpool.StringEntry;
import java.lang.reflect.Constructor;
import java.lang.reflect.Modifier;
import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.StreamSupport;

import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.RegisterExtracts;
import org.bdinetwork.asr.attribute.RegisterExtractsStub;
import org.bdinetwork.asr.onboarding.ConsumedAttestation;
import org.bdinetwork.asr.onboarding.EnrichmentStep;
import org.bdinetwork.asr.onboarding.OnboardingCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierSchemeVerifiedCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierVatValidCheck;
import org.bdinetwork.marketplace.asr.checks.RegisterActiveCheck;
import org.bdinetwork.marketplace.asr.checks.RegisterEntryPresentCheck;
import org.bdinetwork.marketplace.asr.checks.RegisterNameMatchCheck;
import org.bdinetwork.marketplace.asr.checks.UndeclaredDirectVatReadingCheck;
import org.bdinetwork.marketplace.asr.checks.UndeclaredRegisterReadingCheck;
import org.bdinetwork.marketplace.asr.vies.VatValidations;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaModifier;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Guards that every marketplace check reading enrichment output declares what it consumes, and that some composed step
/// can produce each declared pair. Without the declaration a `PENDING` check cannot name the step it waits on.
///
/// @apiNote Lives in this internal zone because the real catalogues it resolves through
///          include [DefaultEvidenceTypeCatalogue].
class ConsumedAttestationsDeclarationTest {

    private static final String CHECKS_PACKAGE = "org.bdinetwork.marketplace.asr.checks";
    private static final String ENRICHED_ATTESTATIONS = CHECKS_PACKAGE + ".EnrichedAttestations";
    private static final Set<String> ENRICHED_EVIDENCE_TYPES = Set.of(EvidenceTypes.REGISTER_EXTRACT,
            EvidenceTypes.VAT_VALIDATION);
    private static final List<String> COUNTRIES = List.of("NL", "BE", "DE");
    private static final EvidenceTypeCatalogues RESOLVER = new EvidenceTypeCatalogues(
            SchemeCheckConsumedAttestationsTest.CATALOGUES);

    @Test
    @DisplayName("every production check reading enrichment output declares a non-empty set")
    void productionChecks_declareWhatTheyConsume() {
        var candidates = enrichmentReadingChecks();

        assertThat(candidates).as("the scan found the register, VAT and scheme checks").hasSizeGreaterThanOrEqualTo(8);
        assertDeclared(candidates);
    }

    @Test
    @DisplayName("the scan covers the register and VAT checks that read enriched attestations")
    void productionScan_coversTheAttestationReadingChecks() {
        assertThat(enrichmentReadingChecks()).contains(RegisterEntryPresentCheck.class, RegisterActiveCheck.class,
                RegisterNameMatchCheck.class, IdentifierVatValidCheck.class);
    }

    @Test
    @DisplayName("the guard selects and names a register-reading check that declares nothing")
    void negativeFixture_isNamed() {
        var fixture = new ClassFileImporter().importClasses(UndeclaredRegisterReadingCheck.class)
                .get(UndeclaredRegisterReadingCheck.class);
        assertThat(readsEnrichmentOutput(fixture)).as("the selection picks the fixture up").isTrue();

        assertThatThrownBy(() -> assertDeclared(List.of(UndeclaredRegisterReadingCheck.class)))
                .isInstanceOf(AssertionError.class).hasMessageContaining(UndeclaredRegisterReadingCheck.class.getName())
                .hasMessageContaining("declare no consumed attestation");
    }

    @Test
    @DisplayName("the guard selects and names a check reading the VIES verdict past EnrichedAttestations")
    void directReadNegativeFixture_isNamed() {
        var fixture = new ClassFileImporter().importClasses(UndeclaredDirectVatReadingCheck.class)
                .get(UndeclaredDirectVatReadingCheck.class);
        assertThat(readsEnrichmentOutput(fixture)).as("the selection picks the fixture up").isTrue();

        assertThatThrownBy(() -> assertDeclared(List.of(UndeclaredDirectVatReadingCheck.class)))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining(UndeclaredDirectVatReadingCheck.class.getName())
                .hasMessageContaining("declare no consumed attestation");
    }

    @Test
    @DisplayName("every declared pair is produced by some step in some country catalogue")
    void everyDeclaredPair_isProducedBySomeStep() {
        var produced = producedPairs();
        var unproduced = new ArrayList<String>();
        for (var checkClass : enrichmentReadingChecks()) {
            for (var pair : instantiate(checkClass).consumedAttestations()) {
                if (!produced.contains(pair)) {
                    unproduced.add(checkClass.getSimpleName() + " -> " + pair);
                }
            }
        }

        assertThat(unproduced).as("pairs no enrichment step produces in any country catalogue").isEmpty();
    }

    /// Fails naming every candidate whose [OnboardingCheck#consumedAttestations()] is empty.
    private static void assertDeclared(List<Class<? extends OnboardingCheck>> candidates) {
        var undeclared = candidates.stream()
                .filter(candidate -> instantiate(candidate).consumedAttestations().isEmpty())
                .map(Class::getName).sorted().toList();
        assertThat(undeclared).as("checks reading enriched attestations, or verifying an identifier scheme, that"
                + " declare no consumed attestation").isEmpty();
    }

    /// Returns the concrete checks in the marketplace checks package that read attestations of an enriched evidence
    /// type, through that package's `EnrichedAttestations` or by naming the type, or
    /// extend [IdentifierSchemeVerifiedCheck].
    private static List<Class<? extends OnboardingCheck>> enrichmentReadingChecks() {
        var classes = new ClassFileImporter().withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
                .importPackages(CHECKS_PACKAGE);
        return classes.stream().filter(javaClass -> javaClass.getPackageName().equals(CHECKS_PACKAGE))
                .filter(javaClass -> javaClass.isAssignableTo(OnboardingCheck.class))
                .filter(javaClass -> !javaClass.getModifiers().contains(JavaModifier.ABSTRACT))
                .filter(ConsumedAttestationsDeclarationTest::readsEnrichmentOutput)
                .<Class<? extends OnboardingCheck>>map(
                        javaClass -> javaClass.reflect().asSubclass(OnboardingCheck.class))
                .sorted(Comparator.comparing(Class::getName)).toList();
    }

    private static boolean readsEnrichmentOutput(JavaClass javaClass) {
        return javaClass.isAssignableTo(IdentifierSchemeVerifiedCheck.class) || javaClass.getMethodCallsFromSelf()
                .stream().anyMatch(call -> ENRICHED_ATTESTATIONS.equals(call.getTargetOwner().getFullName()))
                || namesAnEnrichedEvidenceType(javaClass.reflect());
    }

    /// Returns whether the class file of `type` holds an enriched evidence type as a string constant, which is how a
    /// check selecting attestations by that type straight through `AttestationReads` shows up.
    ///
    /// @implNote The constants are compile-time `String`s that javac inlines, so no field access to
    ///           [EvidenceTypes] survives for ArchUnit to see; the constant pool is where the value lands.
    private static boolean namesAnEnrichedEvidenceType(Class<?> type) {
        var resource = type.getName().replace('.', '/') + ".class";
        try (var classFile = type.getClassLoader().getResourceAsStream(resource)) {
            if (classFile == null) {
                throw new IllegalStateException("no class file for " + type.getName());
            }
            return StreamSupport.stream(ClassFile.of().parse(classFile.readAllBytes()).constantPool().spliterator(),
                    false).anyMatch(
                            entry -> entry instanceof StringEntry string
                                    && ENRICHED_EVIDENCE_TYPES.contains(string.stringValue()));
        } catch (IOException e) {
            throw new UncheckedIOException("cannot read the class file of " + type.getName(), e);
        }
    }

    /// Returns every (scheme, Attestation Type) pair some marketplace or tenant step's evidence types attest, in any of
    /// the countries the catalogues claim.
    private static Set<ConsumedAttestation> producedPairs() {
        var steps = new ClassFileImporter().withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
                .importPackages("org.bdinetwork.marketplace", "nl.ctn").stream()
                .filter(javaClass -> javaClass.isAssignableTo(EnrichmentStep.class))
                .filter(javaClass -> !javaClass.isInterface()
                        && !javaClass.getModifiers().contains(JavaModifier.ABSTRACT))
                .map(javaClass -> (EnrichmentStep<?>) instantiate(javaClass.reflect())).toList();
        assertThat(steps).as("the scan found the enrichment steps").hasSizeGreaterThanOrEqualTo(7);
        return steps.stream().flatMap(step -> step.producedEvidenceTypes().stream())
                .flatMap(
                        type -> COUNTRIES.stream().flatMap(country -> RESOLVER.declarationsFor(type, country).stream()))
                .flatMap(declaration -> ConsumedAttestation.from(declaration).stream())
                .collect(Collectors.toUnmodifiableSet());
    }

    /// Builds `type` through its widest constructor, handing it the real catalogues and inert stand-ins for every other
    /// collaborator. Reading a declaration reaches none of them.
    @SuppressWarnings("unchecked")
    private static <T> T instantiate(Class<T> type) {
        var constructor = (Constructor<T>) Arrays.stream(type.getDeclaredConstructors())
                .filter(candidate -> !Modifier.isPrivate(candidate.getModifiers()))
                .max(Comparator.comparingInt(Constructor::getParameterCount)).orElseThrow();
        var arguments = Arrays.stream(constructor.getParameterTypes()).map(ConsumedAttestationsDeclarationTest::standIn)
                .toArray();
        try {
            constructor.setAccessible(true);
            return constructor.newInstance(arguments);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException("cannot build " + type.getName() + " to read its declaration", e);
        }
    }

    private static Object standIn(Class<?> parameterType) {
        if (parameterType == List.class) {
            return SchemeCheckConsumedAttestationsTest.CATALOGUES;
        }
        if (parameterType == Optional.class) {
            return Optional.empty();
        }
        if (parameterType == Clock.class) {
            return Clock.systemUTC();
        }
        if (parameterType == int.class) {
            return 0;
        }
        if (parameterType == Duration.class) {
            return Duration.ZERO;
        }
        if (parameterType == RegisterExtracts.class) {
            return RegisterExtractsStub.noExtract();
        }
        if (parameterType == VatValidations.class) {
            return (VatValidations) evidence -> new VatValidations.VatVerdict(false);
        }
        return nullStandIn();
    }

    @SuppressWarnings("NullAway")
    private static Object nullStandIn() {
        return null;
    }
}
