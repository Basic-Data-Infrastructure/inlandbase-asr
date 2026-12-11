package org.bdinetwork.asr;

import java.lang.annotation.Annotation;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.stream.Stream;

import org.junit.jupiter.api.ClassOrderer;
import org.junit.jupiter.api.ClassOrdererContext;

/// A [ClassOrderer] that groups test classes by the test stack they need — their `@TestProfile` plus their
/// test-resource set. Classes needing the same stack run back-to-back, so its containers start once.
///
/// @apiNote Registered as Quarkus's secondary orderer through the `quarkus.test.class-orderer` system property, set on
///          both test plugins in `pom.xml`. [io.quarkus.test.junit.util.QuarkusTestProfileAwareClassOrderer] runs it
///          before its own passes, and those passes preserve this order because a Quarkus classloader serves exactly one
///          stack. [QuarkusTestClassOrderingTest] records why the default order does not suffice and guards the wiring.
/// @implNote Grouping pays off because Quarkus keeps a DevService alive across an application restart only while the
///           next application asks for the same one. A class needing a different stack, scheduled between two that share
///           one, discards the shared stack's containers — for the browser-e2e stacks, a ~17 s Keycloak.
///
///           Annotations are matched by name rather than by `Class`. A `@QuarkusTest` class reaches an orderer already
///           loaded by a [io.quarkus.bootstrap.classloading.QuarkusClassLoader], so its annotation types are different
///           `Class` objects from the ones on this class's classloader and `isAnnotationPresent` would answer `false`
///           for every one of them.
public class TestStackClassOrderer implements ClassOrderer {

    static final String QUARKUS_TEST = "io.quarkus.test.junit.QuarkusTest";

    private static final String TEST_PROFILE = "io.quarkus.test.junit.TestProfile";
    private static final List<String> TEST_RESOURCE_ANNOTATIONS = List.of("io.quarkus.test.common.QuarkusTestResource",
            "io.quarkus.test.common.WithTestResource");

    @Override
    public void orderClasses(ClassOrdererContext context) {
        context.getClassDescriptors().sort(Comparator.comparing(descriptor -> orderKey(descriptor.getTestClass())));
    }

    /// Answers whether `testClass` carries the named annotation, matching by name for the reason given on this class.
    static boolean carries(Class<?> testClass, String annotationTypeName) {
        return annotations(testClass).anyMatch(annotation -> named(annotation, annotationTypeName));
    }

    /// The profile and test-resource set that together decide which containers a class's application needs.
    static String testStack(Class<?> testClass) {
        return profileName(testClass) + " + " + testResources(testClass);
    }

    static String orderKey(Class<?> testClass) {
        return testStack(testClass) + " + " + testClass.getName();
    }

    private static String profileName(Class<?> testClass) {
        return annotations(testClass).filter(annotation -> named(annotation, TEST_PROFILE))
                .map(annotation -> className(member(annotation, "value").orElseThrow())).findFirst()
                .orElse("<no profile>");
    }

    /// The class's test resources as a sorted, stable description — sorted because declaration order does not affect
    /// which containers Quarkus brings up.
    private static String testResources(Class<?> testClass) {
        return annotations(testClass).flatMap(TestStackClassOrderer::unwrapRepeatable)
                .filter(annotation -> TEST_RESOURCE_ANNOTATIONS.contains(annotation.annotationType().getName()))
                .map(TestStackClassOrderer::describeResource).sorted().distinct().toList().toString();
    }

    private static String describeResource(Annotation resource) {
        return className(member(resource, "value").orElseThrow()) + scopeOf(resource);
    }

    /// The resource's scope, however its annotation type spells it: `@QuarkusTestResource` carries a boolean
    /// `restrictToAnnotatedClass`, `@WithTestResource` a `TestResourceScope` enum.
    private static String scopeOf(Annotation resource) {
        return member(resource, "restrictToAnnotatedClass").map(Boolean.TRUE::equals)
                .map(restricted -> restricted ? "[per-class]" : "[global]")
                .or(() -> member(resource, "scope").map(scope -> "[" + scope + "]")).orElse("");
    }

    /// Expands a repeatable annotation's synthetic `List` container into its members, passing anything else through.
    private static Stream<Annotation> unwrapRepeatable(Annotation annotation) {
        boolean isContainer = TEST_RESOURCE_ANNOTATIONS.stream()
                .anyMatch(resource -> named(annotation, resource + "$List"));
        return isContainer ? Stream.of((Annotation[]) member(annotation, "value").orElseThrow())
                : Stream.of(annotation);
    }

    private static Stream<Annotation> annotations(Class<?> testClass) {
        return Stream.of(testClass.getAnnotations());
    }

    private static boolean named(Annotation annotation, String annotationTypeName) {
        return annotation.annotationType().getName().equals(annotationTypeName);
    }

    private static String className(Object value) {
        return ((Class<?>) value).getName();
    }

    /// Reads an annotation member reflectively, empty when this annotation type has no such member — which is how the
    /// two resource annotations' differing scope members are both tolerated.
    private static Optional<Object> member(Annotation annotation, String name) {
        try {
            return Optional.of(annotation.annotationType().getMethod(name).invoke(annotation));
        } catch (NoSuchMethodException e) {
            return Optional.empty();
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(
                    "Cannot read " + name + "() from @" + annotation.annotationType().getSimpleName(), e);
        }
    }
}
