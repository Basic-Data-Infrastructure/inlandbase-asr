package org.bdinetwork.asr;

import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.error.ProblemException;
import org.bdinetwork.asr.onboarding.EnrichmentStep;
import org.bdinetwork.asr.onboarding.GuardEvaluator;
import org.bdinetwork.asr.onboarding.OnboardingCheck;
import org.bdinetwork.asr.onboarding.OnboardingEnricher;
import org.bdinetwork.asr.onboarding.OnboardingEvaluator;
import org.bdinetwork.asr.onboarding.OnboardingRequirement;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.testsupport.NotCoreTestFixtures;
import org.jspecify.annotations.NullMarked;
import org.jspecify.annotations.NullUnmarked;

import com.tngtech.archunit.base.DescribedPredicate;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.domain.JavaMethod;
import com.tngtech.archunit.core.domain.JavaPackage;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.methods;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;

/// ArchUnit rules that pin the layering and null-safety conventions of the production packages.
@AnalyzeClasses(packages = { "org.bdinetwork", "nl.ctn" }, importOptions = { ImportOption.DoNotIncludeTests.class,
        NotCoreTestFixtures.class })
public class ArchitectureTest {

    @ArchTest
    static final ArchRule packages_must_be_null_marked = classes()
            .should(new ArchCondition<JavaClass>("be in a null-marked or null-unmarked package") {
                @Override
                public void check(JavaClass item, ConditionEvents events) {
                    JavaPackage pkg = item.getPackage();
                    // We only check packages within our own code
                    if (!pkg.getName().startsWith("org.bdinetwork") && !pkg.getName().startsWith("nl.ctn")) {
                        return;
                    }
                    boolean isMarked = pkg.isAnnotatedWith(NullMarked.class) || pkg.isAnnotatedWith(NullUnmarked.class);
                    if (!isMarked) {
                        events.add(SimpleConditionEvent.violated(item, "Package " + pkg.getName()
                                + " is missing @NullMarked or @NullUnmarked in package-info.java"));
                    }
                }
            }).as("All own packages must explicitly declare nullability via @NullMarked or @NullUnmarked");

    @ArchTest
    static final ArchRule only_jspecify_annotations_allowed = noClasses().should().dependOnClassesThat()
            .haveNameMatching("javax\\.annotation\\.(Nonnull|Nullable|CheckForNull|ParametersAreNonnullByDefault).*")
            .orShould().dependOnClassesThat().haveNameMatching("jakarta\\.annotation\\.(Nonnull|Nullable).*").orShould()
            .dependOnClassesThat().haveNameMatching("org\\.jetbrains\\.annotations\\..*").orShould()
            .dependOnClassesThat().haveNameMatching("edu\\.umd\\.cs\\.findbugs\\.annotations\\..*")
            .as("Only JSpecify annotations (@NullMarked, @Nullable, @NullUnmarked) should be used for nullability");

    @ArchTest
    static final ArchRule class_level_null_marked_is_redundant = classes().that()
            .haveSimpleNameNotEndingWith("package-info")
            .should(new ArchCondition<JavaClass>("not have redundant @NullMarked if package is already @NullMarked") {
                @Override
                public void check(JavaClass item, ConditionEvents events) {
                    if (item.isAnnotatedWith(NullMarked.class) && item.getPackage().isAnnotatedWith(NullMarked.class)) {
                        events.add(SimpleConditionEvent.violated(item,
                                "Class " + item.getName() + " has redundant @NullMarked; package is already marked"));
                    }
                }
            });

    /// A DTO is a record, or an interface that a set of records implements as the variants of one wire union.
    @ArchTest
    static final ArchRule dtos_should_be_records = classes().that().resideInAPackage("..dto..").and()
            .haveSimpleNameNotEndingWith("Test").and().haveSimpleNameNotEndingWith("package-info").should().beRecords()
            .orShould().beInterfaces();

    @ArchTest
    static void dtos_should_be_in_dto_package(JavaClasses classes) {
        ArchRule rule = classes().that().haveSimpleNameEndingWith("Req").or().haveSimpleNameEndingWith("Resp").or()
                .haveSimpleNameEndingWith("ReqResp").should().resideInAPackage("..dto..")
                .as("DTOs should reside in a .dto package");
        rule.check(classes);
    }

    @ArchTest
    static void dtos_should_have_proper_suffix(JavaClasses classes) {
        ArchRule rule = classes().that().resideInAPackage("..dto..").and().haveSimpleNameNotEndingWith("Test").and()
                .haveSimpleNameNotEndingWith("package-info").should().haveSimpleNameEndingWith("Req").orShould()
                .haveSimpleNameEndingWith("Resp").orShould().haveSimpleNameEndingWith("ReqResp");
        rule.check(classes);
    }

    @ArchTest
    static final ArchRule req_dtos_should_not_depend_on_resp_dtos = noClasses().that().haveSimpleNameEndingWith("Req")
            .should().dependOnClassesThat().haveSimpleNameEndingWith("Resp")
            .as("Request DTOs should not depend on Response DTOs");

    @ArchTest
    static final ArchRule resp_dtos_should_not_depend_on_req_dtos = noClasses().that().haveSimpleNameEndingWith("Resp")
            .should().dependOnClassesThat().haveSimpleNameEndingWith("Req")
            .as("Response DTOs should not depend on Request DTOs");

    @ArchTest
    static final ArchRule bdi_core_should_not_access_marketplace_or_ctn = noClasses().that()
            .resideInAPackage("org.bdinetwork.asr..").should().dependOnClassesThat()
            .resideInAnyPackage("org.bdinetwork.marketplace..", "nl.ctn..");

    @ArchTest
    static final ArchRule marketplace_should_not_access_ctn = noClasses().that()
            .resideInAPackage("org.bdinetwork.marketplace..").should().dependOnClassesThat()
            .resideInAPackage("nl.ctn..");

    /// We prefer plugins instead of hard-coded implementations in the core. While this rule might be too strict in the
    /// future, for now we keep it as a warning sign. Disabling or limiting it later is always an option.
    @ArchTest
    static final ArchRule core_carries_no_concrete_onboarding_checks = noClasses().that()
            .areAssignableTo(OnboardingCheck.class).and().areNotInterfaces().should()
            .resideInAPackage("org.bdinetwork.asr..")
            .as("Core (org.bdinetwork.asr) must carry no concrete OnboardingCheck implementation; checks are composition "
                    + "material owned by the marketplace (ADR-00024, COMP-305)");

    /// We prefer plugins instead of hard-coded implementations in the core. While this rule might be too strict in the
    /// future, for now we keep it as a warning sign. Disabling or limiting it later is always an option.
    @ArchTest
    static final ArchRule core_carries_no_concrete_onboarding_enrichers = noClasses().that()
            .areAssignableTo(OnboardingEnricher.class).and().areNotInterfaces().should()
            .resideInAPackage("org.bdinetwork.asr..")
            .as("Core (org.bdinetwork.asr) must carry no concrete OnboardingEnricher/SubmissionEnricher/ReviewEnricher "
                    + "implementation; enrichers live in the marketplace or nl.ctn (ADR-00026/ADR-00030, COMP-305)");

    /// The onboarding SPI hands a check, a guard and a step a read-only view, never the entity (TDR-CORE-0099): a
    /// method taking the request or one of its identifiers would let an implementation reach the persistence model
    /// through the back door. The one exception is [EnrichmentStep#write], which extends the request's identifiers in
    /// place. `EnrichmentProvenance` is named by its former name so that the entity-taking statics it held
    /// cannot return.
    @ArchTest
    static final ArchRule onboarding_spi_takes_views_not_entities = methods().that().areDeclaredInClassesThat()
            .haveNameMatching("org\\.bdinetwork\\.asr\\.(onboarding\\.(OnboardingCheck|OnboardingRequirement"
                    + "|OnboardingEvaluator|Evaluation|GuardEvaluator|EnrichmentStep|EnrichmentProvenance)"
                    + "|attribute\\.DerivedIdentifierPolicy)")
            .should(takeNoEntityParameterExceptStepWrite())
            .as("Onboarding SPI methods take a view (CheckView, GuardView, EnrichmentView, IdentifierView), not "
                    + "OnboardingRequest or LegalEntityIdentifier; only EnrichmentStep.write takes the request "
                    + "(TDR-CORE-0099)");

    /// The SPI rule above sees only what the interfaces declare. An implementation could still add its own
    /// entity-taking overload of an SPI verb — say `enrich(OnboardingRequest)` — that nothing calls, because the engine
    /// invokes only the view-taking member. This rule closes that gap on the implementors: none of them declares an
    /// SPI-verb method taking the request or one of its identifiers.
    @ArchTest
    static final ArchRule onboarding_spi_implementations_take_views_not_entities = methods().that()
            .areDeclaredInClassesThat(implementOnboardingSpi()).and()
            .haveNameMatching("enrich|evaluate|evaluationOf|getAttributeRequirements|vet.*")
            .should(takeNoEntityParameterExceptStepWrite())
            .as("Onboarding SPI implementations declare no entity-taking overload of an SPI verb; the engine calls "
                    + "only the view-taking member (TDR-CORE-0099)");

    private static DescribedPredicate<JavaClass> implementOnboardingSpi() {
        return DescribedPredicate.describe("implement an onboarding SPI",
                javaClass -> !javaClass.isInterface() && (javaClass.isAssignableTo(OnboardingCheck.class)
                        || javaClass.isAssignableTo(OnboardingRequirement.class)
                        || javaClass.isAssignableTo(OnboardingEvaluator.class)
                        || javaClass.isAssignableTo(GuardEvaluator.class)
                        // package-private, so named: a guard step vets on the guard path without being a GuardEvaluator
                        || javaClass.isAssignableTo("org.bdinetwork.asr.onboarding.internal.GuardStep")
                        || javaClass.isAssignableTo(EnrichmentStep.class)));
    }

    private static ArchCondition<JavaMethod> takeNoEntityParameterExceptStepWrite() {
        return new ArchCondition<>("take no OnboardingRequest or LegalEntityIdentifier parameter") {
            @Override
            public void check(JavaMethod method, ConditionEvents events) {
                boolean takesEntity = method.getRawParameterTypes().stream()
                        .anyMatch(type -> type.isEquivalentTo(OnboardingRequest.class)
                                || type.isEquivalentTo(LegalEntityIdentifier.class));
                boolean stepWrite = method.getOwner().isEquivalentTo(EnrichmentStep.class)
                        && method.getName().equals("write");
                if (takesEntity && !stepWrite) {
                    events.add(SimpleConditionEvent.violated(method, method.getFullName() + " takes an entity"));
                }
            }
        };
    }

    @ArchTest
    static final ArchRule domain_exceptions_must_extend_problem_exception = classes().that()
            .resideInAPackage("..exceptions..").and().areNotInterfaces().should().beAssignableTo(ProblemException.class)
            .as("All domain exceptions must extend ProblemException to ensure decentralized REST error mapping (TDR-CORE-0045)");

    /// `asr.common` is the shared kernel every module composes over (ADR-00011, COMP-1032): it must stay a plain
    /// value/identifier layer with no persistence dependency, so that no module's Hibernate mapping choices leak into
    /// code every other module imports. Raised by the COMP-1032 review.
    @ArchTest
    static final ArchRule common_must_not_depend_on_jpa = noClasses().that()
            .resideInAPackage("org.bdinetwork.asr.common..").should().dependOnClassesThat()
            .resideInAPackage("jakarta.persistence..")
            .as("org.bdinetwork.asr.common must not depend on jakarta.persistence (it is a shared kernel, not a"
                    + " persistence-owning module)");

}
