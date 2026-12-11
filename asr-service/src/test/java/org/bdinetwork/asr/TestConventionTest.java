package org.bdinetwork.asr;

import java.lang.reflect.AnnotatedElement;
import java.lang.reflect.Executable;
import java.lang.reflect.Method;
import java.lang.reflect.Parameter;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import javax.sql.DataSource;

import jakarta.enterprise.context.NormalScope;
import jakarta.enterprise.event.Observes;
import jakarta.enterprise.event.ObservesAsync;
import jakarta.enterprise.inject.Produces;
import jakarta.inject.Inject;
import jakarta.inject.Scope;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;

import org.hibernate.StatelessSession;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.tngtech.archunit.base.DescribedPredicate;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaMethod;
import com.tngtech.archunit.core.domain.JavaMethodCall;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.methods;

/// ArchUnit rules that pin the test conventions, so an empty or assertion-free test fails the build.
@AnalyzeClasses(packages = { "org.bdinetwork", "nl.ctn" })
public class TestConventionTest {

    private static final String DB_TAG = "requires-database";
    private static final String LIVE_SMOKE_TAG = "live-smoke";

    /// A `*IT` class without a class-level tier tag matches only failsafe's default `**/*IT.java` execution, which is
    /// skipped unless `-Plive-smoke` enables it for live-smoke classes — so the class never runs at all, silently. A tag
    /// on a method rather than the class itself does not move the class into the right execution either.
    /// `KubernetesManifestIT` and `BackendImageMigrationIT` are the deliberate exceptions, each gated separately by its
    /// own execution (`verify-kubernetes-manifest`, `verify-backend-image-migration`).
    @ArchTest
    static final ArchRule it_classes_carry_a_class_level_tier_tag = classes().that().haveSimpleNameEndingWith("IT")
            .and().areTopLevelClasses().and()
            .doNotHaveFullyQualifiedName("org.bdinetwork.asr.deployment.KubernetesManifestIT").and()
            .doNotHaveFullyQualifiedName("org.bdinetwork.asr.deployment.BackendImageMigrationIT")
            .should(new ArchCondition<>(
                    "carry a class-level @Tag(\"%s\") or @Tag(\"%s\")".formatted(DB_TAG, LIVE_SMOKE_TAG)) {
                @Override
                public void check(JavaClass javaClass, ConditionEvents events) {
                    Set<String> tags = tagValues(javaClass.reflect());
                    if (!tags.contains(DB_TAG) && !tags.contains(LIVE_SMOKE_TAG)) {
                        events.add(SimpleConditionEvent.violated(javaClass, String.format(
                                "%s has no class-level @Tag(\"%s\")/@Tag(\"%s\"), so it matches only failsafe's "
                                        + "default execution, which runs only live-smoke classes — it would never run at "
                                        + "all, in neither that execution nor database-integration-tests. Tag "
                                        + "the class (not just methods).",
                                javaClass.getName(), DB_TAG, LIVE_SMOKE_TAG)));
                    }
                }
            });

    /// A `requires-database` tag on a class matching neither surefire's `*Test` nor failsafe's `*IT` pattern selects
    /// the class into no execution at all: it compiles, never runs, and `verify` stays green.
    @ArchTest
    static final ArchRule db_tagged_classes_match_an_executed_name_pattern = classes()
            .that(new DescribedPredicate<>("carry @Tag(\"%s\") on the class or a method".formatted(DB_TAG)) {
                @Override
                public boolean test(JavaClass javaClass) {
                    if (!javaClass.isTopLevelClass()) {
                        return false; // nested classes run via their enclosing class's file-name pattern
                    }
                    Class<?> reflected = javaClass.reflect();
                    return tagValues(reflected).contains(DB_TAG) || Arrays.stream(reflected.getDeclaredMethods())
                            .anyMatch(method -> tagValues(method).contains(DB_TAG));
                }
            }).should().haveSimpleNameEndingWith("Test").orShould().haveSimpleNameEndingWith("IT")
            .because("only *Test.java (surefire) and *IT.java (failsafe) are ever selected; any other name means "
                    + "the tagged tests silently never run (COMP-394)");

    /// The beans the default persistence unit and datasource provide, and every subtype of them (`Session`,
    /// `SessionFactory`, `AgroalDataSource`).
    private static final List<Class<?>> PERSISTENCE_BEAN_TYPES = List.of(EntityManager.class,
            EntityManagerFactory.class, StatelessSession.class, DataSource.class);

    /// The `fast` rung deactivates the datasource, and Quarkus then refuses to boot when any bean of the application, a
    /// test class included, injects an inactive persistence bean directly — so one such injection point skips every
    /// `@QuarkusTest` of the tier. `Instance<T>` defers the lookup to the moment of use, which a test that never runs
    /// never reaches.
    @ArchTest
    static final ArchRule persistence_beans_are_injected_through_instance = classes()
            .should(new ArchCondition<>("inject persistence beans only through Instance<T>") {
                @Override
                public void check(JavaClass javaClass, ConditionEvents events) {
                    directPersistenceInjectionPoints(javaClass.reflect())
                            .forEach(point -> events.add(SimpleConditionEvent.violated(javaClass, String.format(
                                    "%s injects a persistence bean directly; with the datasource inactive (verify "
                                            + "fast) no @QuarkusTest can boot. Inject Instance<T> and call get() where "
                                            + "it is used.",
                                    point))));
                }
            });

    private static Stream<String> directPersistenceInjectionPoints(Class<?> type) {
        return Stream.concat(injectedPersistenceFields(type), injectedPersistenceParameters(type));
    }

    private static Stream<String> injectedPersistenceFields(Class<?> type) {
        return Arrays.stream(type.getDeclaredFields())
                .filter(field -> field.isAnnotationPresent(Inject.class) && isPersistenceBean(field.getType()))
                .map(field -> type.getName() + "#" + field.getName());
    }

    private static Stream<String> injectedPersistenceParameters(Class<?> type) {
        Stream<Executable> injectingExecutables = Stream.concat(
                Arrays.stream(type.getDeclaredConstructors())
                        .filter(constructor -> constructor.isAnnotationPresent(Inject.class) || isBeanClass(type)),
                Arrays.stream(type.getDeclaredMethods()).filter(TestConventionTest::isInjectingMethod));
        return injectingExecutables.flatMap(executable -> Arrays.stream(executable.getParameters())
                .filter(parameter -> !isObservedEvent(parameter) && isPersistenceBean(parameter.getType()))
                .map(parameter -> executable + " parameter " + parameter.getName()));
    }

    private static boolean isPersistenceBean(Class<?> type) {
        return PERSISTENCE_BEAN_TYPES.stream().anyMatch(beanType -> beanType.isAssignableFrom(type));
    }

    /// A class carrying a scope annotation is a bean; its constructor parameters are injection points, which errs
    /// towards flagging a constructor CDI would not pick.
    private static boolean isBeanClass(Class<?> type) {
        return Arrays.stream(type.getAnnotations()).map(annotation -> annotation.annotationType())
                .anyMatch(annotationType -> annotationType.isAnnotationPresent(Scope.class)
                        || annotationType.isAnnotationPresent(NormalScope.class));
    }

    /// Initializer, producer and observer methods, whose parameters other than the observed event are injection points.
    private static boolean isInjectingMethod(Method method) {
        return method.isAnnotationPresent(Inject.class) || method.isAnnotationPresent(Produces.class)
                || Arrays.stream(method.getParameters()).anyMatch(TestConventionTest::isObservedEvent);
    }

    private static boolean isObservedEvent(Parameter parameter) {
        return parameter.isAnnotationPresent(Observes.class) || parameter.isAnnotationPresent(ObservesAsync.class);
    }

    /// Tag values via reflection: `getAnnotationsByType` unwraps the repeatable `@Tags` container (a class carrying
    /// both `requires-database` and `browser-e2e` compiles into one) and honors `@Tag`'s `@Inherited`.
    private static Set<String> tagValues(AnnotatedElement element) {
        return Arrays.stream(element.getAnnotationsByType(Tag.class)).map(Tag::value)
                .collect(Collectors.toUnmodifiableSet());
    }

    @ArchTest
    static final ArchRule tests_should_not_be_empty = methods().that().areAnnotatedWith(Test.class)
            .should(new ArchCondition<>("have at least one assertion or assertion-starting call") {
                @Override
                public void check(JavaMethod method, ConditionEvents events) {
                    boolean hasAssertion = method.getMethodCallsFromSelf().stream().anyMatch(this::isAssertionCall);

                    if (!hasAssertion) {
                        events.add(SimpleConditionEvent.violated(method, String.format(
                                "Test method %s has no assertions. Either implement it, remove it, or mark it with @Disabled. (TDR-CORE-0105)",
                                method.getFullName())));
                    }
                }

                private boolean isAssertionCall(JavaMethodCall call) {
                    String targetClass = call.getTargetOwner().getName();
                    String targetMethod = call.getName();

                    // JUnit 5
                    if (targetClass.equals("org.junit.jupiter.api.Assertions") && targetMethod.startsWith("assert")) {
                        return true;
                    }
                    // AssertJ
                    if (targetClass.equals("org.assertj.core.api.Assertions")
                            && targetMethod.startsWith("assertThat")) {
                        return true;
                    }
                    // RestAssured
                    if (targetClass.equals("io.restassured.RestAssured")
                            && (targetMethod.equals("given") || targetMethod.equals("when"))) {
                        return true;
                    }
                    // ArchUnit ConditionEvents (for ArchUnit tests)
                    if (targetClass.equals("com.tngtech.archunit.lang.ConditionEvents") && targetMethod.equals("add")) {
                        return true;
                    }
                    // Mockito verify
                    if (targetClass.equals("org.mockito.Mockito")
                            && (targetMethod.equals("verify") || targetMethod.equals("verifyNoInteractions"))) {
                        return true;
                    }
                    // BDI/ASR custom assertion helpers (if any)
                    if (targetClass.startsWith("org.bdinetwork") && targetMethod.startsWith("assert")) {
                        return true;
                    }

                    return false;
                }
            });
}
