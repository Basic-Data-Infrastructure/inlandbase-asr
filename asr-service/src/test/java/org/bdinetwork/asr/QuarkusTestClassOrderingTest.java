package org.bdinetwork.asr;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.lang.annotation.Annotation;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.ClassDescriptor;
import org.junit.jupiter.api.ClassOrderer;
import org.junit.jupiter.api.ClassOrdererContext;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Guards the three parts of the [TestStackClassOrderer] wiring that keep same-stack `@QuarkusTest` classes adjacent:
/// Quarkus's own orderer is still in charge, both test plugins still hand it the project orderer, and the resulting
/// order still groups the module's real test classes.
///
/// @apiNote The default order cannot deliver adjacency on its own.
///          [io.quarkus.test.junit.util.QuarkusTestProfileAwareClassOrderer] groups by classloader. Shared resources
///          (without `restrictToAnnotatedClass = true`) let classes sharing a profile share a classloader, so they sort
///          together; the orderer's job is to keep those profile groups contiguous so we don't flip-flop between
///          profiles and restart the containers.
class QuarkusTestClassOrderingTest {

    private static final Path TEST_SOURCE_ROOT = ModuleFiles.at("src/test/java");
    private static final Path TEST_RESOURCE_ROOT = ModuleFiles.at("src/test/resources");
    private static final Path POM = ModuleFiles.at("pom.xml");

    /// The Quarkus config key that names the secondary orderer, as set in `pom.xml`.
    private static final String ORDERER_CONFIG_KEY = "quarkus.test.class-orderer";

    private static final Pattern QUARKUS_TEST_ANNOTATION = Pattern.compile("@QuarkusTest\\b");

    /// Well below the ~90 `@QuarkusTest` classes the module has, but far enough above zero that a source scan which has
    /// stopped matching anything fails here instead of passing vacuously.
    private static final int FEWEST_PLAUSIBLE_QUARKUS_TESTS = 20;

    private static final Pattern ORDERER_PROPERTY = Pattern
            .compile("<" + Pattern.quote(ORDERER_CONFIG_KEY) + ">\\s*([\\w.$]+)\\s*</"
                    + Pattern.quote(ORDERER_CONFIG_KEY)
                    + ">");

    @Test
    @DisplayName("no project junit-platform.properties shadows the one inside quarkus-junit")
    void projectJunitPlatformProperties_doesNotExist() {
        assertThat(TEST_RESOURCE_ROOT.resolve("junit-platform.properties"))
                .as("`quarkus-junit` ships its own junit-platform.properties setting BOTH "
                        + "junit.jupiter.testclass.order.default (the profile-aware orderer this module's ordering "
                        + "builds on) and junit.jupiter.extensions.autodetection.enabled. JUnit reads only the FIRST "
                        + "junit-platform.properties on the classpath, so a project copy silently replaces both. If "
                        + "project-level JUnit config is genuinely needed, copy those two Quarkus lines into it and "
                        + "relax this guard deliberately.")
                .doesNotExist();
    }

    @Test
    @DisplayName("both surefire and failsafe hand the project orderer to Quarkus as the secondary class orderer")
    void pom_wiresTheProjectClassOrdererOnBothTestPlugins() {
        assertThat(configuredOrdererNames()).as(
                "`%s` must be set to %s on BOTH the surefire and the failsafe `systemPropertyVariables` in pom.xml. "
                        + "Each plugin forks its own JVM and reads its own system properties, so one copy leaves the "
                        + "other tier ordering alphabetically by class name — and failsafe is the tier where it pays, "
                        + "because the browser-e2e stacks each carry a ~17 s Keycloak.",
                ORDERER_CONFIG_KEY, TestStackClassOrderer.class.getName())
                .containsExactly(TestStackClassOrderer.class.getName(), TestStackClassOrderer.class.getName());
    }

    @Test
    @DisplayName("the configured order keeps every test stack of the real @QuarkusTest classes contiguous")
    void configuredOrder_keepsEveryTestStackContiguous() {
        List<Class<?>> quarkusTestClasses = quarkusTestClasses();
        assertThat(quarkusTestClasses)
                .as("too few @QuarkusTest classes discovered — this guard's source scan is stale, "
                        + "so it would pass while ordering nothing")
                .hasSizeGreaterThan(FEWEST_PLAUSIBLE_QUARKUS_TESTS);

        List<Class<?>> ordered = applyConfiguredOrderer(quarkusTestClasses);

        assertThat(splitStacks(ordered)).as(
                "These test stacks are split across the computed class order: each listed stack has a class needing a "
                        + "different stack scheduled between two of its members, which discards and restarts the "
                        + "shared stack's containers. Order @QuarkusTest classes by test stack.")
                .isEmpty();
    }

    /// Reports the test stacks the order enters more than once, each mapped to the classes that re-enter it.
    private static Map<String, List<String>> splitStacks(List<Class<?>> ordered) {
        Map<String, List<String>> entriesPerStack = new LinkedHashMap<>();
        String previousStack = null;
        for (Class<?> testClass : ordered) {
            String stack = TestStackClassOrderer.testStack(testClass);
            if (!stack.equals(previousStack)) {
                entriesPerStack.computeIfAbsent(stack, key -> new ArrayList<>()).add(testClass.getSimpleName());
                previousStack = stack;
            }
        }
        var split = new LinkedHashMap<String, List<String>>();
        entriesPerStack.forEach((stack, entries) -> {
            if (entries.size() > 1) {
                split.put(stack, entries);
            }
        });
        return split;
    }

    /// Applies whatever orderer `pom.xml` configures and returns the class order it computes. Falls back to JUnit's own
    /// [ClassOrderer.ClassName], which is what the suite runs when the property is absent — so an unwired build reports
    /// the resulting split stacks rather than a load failure.
    private static List<Class<?>> applyConfiguredOrderer(List<Class<?>> testClasses) {
        ClassOrderer orderer = configuredOrdererNames().stream().findFirst()
                .map(QuarkusTestClassOrderingTest::instantiate).orElseGet(ClassOrderer.ClassName::new);

        var descriptors = new ArrayList<ClassDescriptor>(testClasses.stream().<ClassDescriptor>map(StubDescriptor::new)
                .toList());
        orderer.orderClasses(new StubContext(descriptors));
        return descriptors.stream().map(ClassDescriptor::getTestClass).toList();
    }

    private static ClassOrderer instantiate(String className) {
        try {
            return (ClassOrderer) Class.forName(className).getDeclaredConstructor().newInstance();
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException("pom.xml configures `" + ORDERER_CONFIG_KEY + "=" + className
                    + "`, but that class is not a loadable no-arg ClassOrderer.", e);
        }
    }

    /// Every `quarkus.test.class-orderer` value `pom.xml` sets, in document order — one per test plugin.
    private static List<String> configuredOrdererNames() {
        return ORDERER_PROPERTY.matcher(read(POM)).results().map(match -> match.group(1)).toList();
    }

    /// Loads every `@QuarkusTest` class in the module's test sources **without initialising** it, so reading its
    /// annotations cannot run test-class static initialisers.
    private static List<Class<?>> quarkusTestClasses() {
        try (var walk = Files.walk(TEST_SOURCE_ROOT)) {
            return walk.filter(Files::isRegularFile).filter(path -> path.getFileName().toString().endsWith(".java"))
                    .filter(path -> QUARKUS_TEST_ANNOTATION.matcher(read(path)).find())
                    .map(QuarkusTestClassOrderingTest::loadUninitialised).flatMap(Optional::stream).toList();
        } catch (IOException e) {
            throw new UncheckedIOException(
                    "Could not walk the test source tree at " + TEST_SOURCE_ROOT.toAbsolutePath(),
                    e);
        }
    }

    private static Optional<Class<?>> loadUninitialised(Path javaFile) {
        String className = TEST_SOURCE_ROOT.relativize(javaFile).toString().replace(".java", "")
                .replace(javaFile.getFileSystem().getSeparator(), ".");
        try {
            Class<?> loaded = Class.forName(className, false, QuarkusTestClassOrderingTest.class.getClassLoader());
            // The scan matches on source text, so a file that merely mentions @QuarkusTest is filtered out here.
            return TestStackClassOrderer.carries(loaded, TestStackClassOrderer.QUARKUS_TEST) ? Optional.of(loaded)
                    : Optional.empty();
        } catch (ClassNotFoundException e) {
            // A nested or non-public top-level type whose file name does not match: not a discovered test class.
            return Optional.empty();
        }
    }

    private static String read(Path file) {
        try {
            return Files.readString(file);
        } catch (IOException e) {
            throw new UncheckedIOException("Could not read " + file.toAbsolutePath(), e);
        }
    }

    /// Minimal [ClassDescriptor] over a plain class — enough for an orderer, which only ever needs the test class and
    /// its annotations.
    private record StubDescriptor(Class<?> testClass) implements ClassDescriptor {

        @Override
        public Class<?> getTestClass() {
            return testClass;
        }

        @Override
        public String getDisplayName() {
            return testClass.getSimpleName();
        }

        @Override
        public <A extends Annotation> Optional<A> findAnnotation(Class<A> annotationType) {
            return Optional.ofNullable(testClass.getAnnotation(annotationType));
        }

        @Override
        public <A extends Annotation> List<A> findRepeatableAnnotations(Class<A> annotationType) {
            return List.of(testClass.getAnnotationsByType(annotationType));
        }

        @Override
        public boolean isAnnotated(Class<? extends Annotation> annotationType) {
            return testClass.isAnnotationPresent(annotationType);
        }
    }

    private record StubContext(List<ClassDescriptor> classDescriptors) implements ClassOrdererContext {

        @Override
        public List<ClassDescriptor> getClassDescriptors() {
            return classDescriptors;
        }

        @Override
        public Optional<String> getConfigurationParameter(String key) {
            return Optional.empty();
        }
    }
}
