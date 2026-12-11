package org.bdinetwork.asr;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;

import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.HttpMethod;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;

import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.testsupport.NotCoreTestFixtures;
import org.junit.jupiter.api.Test;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaMethod;
import com.tngtech.archunit.core.domain.JavaParameterizedType;
import com.tngtech.archunit.core.domain.JavaType;
import com.tngtech.archunit.core.domain.JavaWildcardType;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.methods;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.arc.profile.IfBuildProfile;

/// Keeps the raw-claims eHerkenning step-up completion out of production: only the signed `/token` completion may be
/// served, because `…/eherkenning/complete` trusts claims the caller types in.
///
/// @implNote Imports main classes only, so the test-only resource that serves `…/eherkenning/complete` to the step-up
///           tests is out of scope by construction. Any HTTP-method annotation counts as a mapping, and the resource's
///           simple name does not matter, so no naming convention can hide a production route. `@Path` and the
///           HTTP-method annotation are resolved through the type hierarchy too, so a route split over an implemented
///           interface or a superclass is seen whole. A method reached through a JAX-RS sub-resource locator (a `@Path`
///           method without an HTTP method) is checked at every full route the locator chains give it: the locator's own
///           route, then the sub-resource method's path, to any depth. A locator counts for a class when its return type
///           is that class or a supertype of it, and a visited set ends cyclic locators. A locator returning `Class<…>`
///           serves a class through the type argument: `Class<? extends X>` and `Class<X>` match `X` and its subtypes,
///           and `Class<?>`, `Class<? super X>` or a raw `Class` match every class, as `Object` does.
///
///           Replacing the `isAssignableTo` match with an exact-type match turns
///           `rule_flagsACompletionReachedThroughALocatorReturningAnInterface` red; replacing the `Class<…>` branch
///           with `return true` turns `rule_ignoresAClassLocatorWhoseBoundTheServingClassDoesNotImplement` and
///           `rule_ignoresAClassLocatorWhoseTypeArgumentIsUnrelatedToTheServingClass` red.
@AnalyzeClasses(packages = { "org.bdinetwork", "nl.ctn" }, importOptions = { ImportOption.DoNotIncludeTests.class,
        NotCoreTestFixtures.class })
public class StepUpCompleteRouteArchitectureTest {

    private static final String FORBIDDEN_SUFFIX = "eherkenning/complete";

    @ArchTest
    static final ArchRule no_production_resource_maps_the_raw_claims_completion = noResourceMapsRawClaimsCompletion();

    @Test
    void rule_flagsAResourceMappingTheRawClaimsCompletion() {
        var fixture = new ClassFileImporter().importClasses(RawClaimsCompletionTestResource.class);

        assertThatThrownBy(() -> noResourceMapsRawClaimsCompletion().check(fixture))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining(RawClaimsCompletionTestResource.class.getName() + ".complete(")
                .hasMessageContaining("/v1/onboarding-requests/{requestId}/eherkenning/complete");
    }

    @Test
    void rule_flagsACompletionWhoseMethodMappingIsInheritedFromAnInterface() {
        var fixture = new ClassFileImporter()
                .importClasses(InterfaceMappedCompletionTestResource.class, CompletionMethodMapping.class);

        assertThatThrownBy(() -> noResourceMapsRawClaimsCompletion().check(fixture))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining(InterfaceMappedCompletionTestResource.class.getName() + ".complete(")
                .hasMessageContaining("/v1/onboarding-requests/{requestId}/eherkenning/complete");
    }

    @Test
    void rule_flagsACompletionWhoseClassPathIsInheritedFromASuperclass() {
        var fixture = new ClassFileImporter()
                .importClasses(SuperclassPathCompletionTestResource.class, CompletionClassPath.class);

        assertThatThrownBy(() -> noResourceMapsRawClaimsCompletion().check(fixture))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining(SuperclassPathCompletionTestResource.class.getName() + ".complete(")
                .hasMessageContaining("/v1/onboarding-requests/{requestId}/eherkenning/complete");
    }

    @Test
    void rule_flagsACompletionReachedThroughASubResourceLocator() {
        var fixture = new ClassFileImporter()
                .importClasses(LocatorRootTestResource.class, LocatedCompletionTestResource.class);

        assertThatThrownBy(() -> noResourceMapsRawClaimsCompletion().check(fixture))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining(LocatedCompletionTestResource.class.getName() + ".complete(")
                .hasMessageContaining("/v1/onboarding-requests/{requestId}/eherkenning/complete");
    }

    @Test
    void rule_flagsACompletionReachedThroughAChainOfSubResourceLocators() {
        var fixture = new ClassFileImporter().importClasses(ChainRootTestResource.class,
                ChainMiddleTestResource.class, ChainLeafTestResource.class);

        assertThatThrownBy(() -> noResourceMapsRawClaimsCompletion().check(fixture))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining(ChainLeafTestResource.class.getName() + ".complete(")
                .hasMessageContaining("/v1/onboarding-requests/{requestId}/eherkenning/complete");
    }

    @Test
    void rule_followsACyclicSubResourceLocatorOnceAndTerminates() {
        var fixture = new ClassFileImporter().importClasses(CyclicLocatorTestResource.class);

        assertThatThrownBy(() -> noResourceMapsRawClaimsCompletion().check(fixture))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining(CyclicLocatorTestResource.class.getName() + ".complete(")
                .hasMessageContaining("/v1/cycle/eherkenning/complete");
    }

    @Test
    void rule_flagsACompletionReachedThroughALocatorReturningAnInterface() {
        var fixture = new ClassFileImporter().importClasses(InterfaceLocatorRootTestResource.class,
                LocatedContract.class, InterfaceServedCompletionTestResource.class);

        assertThatThrownBy(() -> noResourceMapsRawClaimsCompletion().check(fixture))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining(InterfaceServedCompletionTestResource.class.getName() + ".complete(")
                .hasMessageContaining("/v1/onboarding-requests/{requestId}/eherkenning/complete");
    }

    @Test
    void rule_flagsACompletionReachedThroughABoundedClassLocator() {
        var fixture = new ClassFileImporter().importClasses(BoundedClassLocatorRootTestResource.class,
                LocatedContract.class, InterfaceServedCompletionTestResource.class);

        assertThatThrownBy(() -> noResourceMapsRawClaimsCompletion().check(fixture))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining(InterfaceServedCompletionTestResource.class.getName() + ".complete(")
                .hasMessageContaining("/v1/onboarding-requests/{requestId}/eherkenning/complete");
    }

    @Test
    void rule_flagsACompletionReachedThroughAnUnboundedClassLocator() {
        var fixture = new ClassFileImporter().importClasses(WildcardClassLocatorRootTestResource.class,
                LocatedCompletionTestResource.class);

        assertThatThrownBy(() -> noResourceMapsRawClaimsCompletion().check(fixture))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining(LocatedCompletionTestResource.class.getName() + ".complete(")
                .hasMessageContaining("/v1/onboarding-requests/{requestId}/eherkenning/complete");
    }

    @Test
    void rule_flagsACompletionReachedThroughARawClassLocator() {
        var fixture = new ClassFileImporter().importClasses(RawClassLocatorRootTestResource.class,
                LocatedCompletionTestResource.class);

        assertThatThrownBy(() -> noResourceMapsRawClaimsCompletion().check(fixture))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining(LocatedCompletionTestResource.class.getName() + ".complete(")
                .hasMessageContaining("/v1/onboarding-requests/{requestId}/eherkenning/complete");
    }

    @Test
    void rule_flagsACompletionReachedThroughAClassLocatorNamingTheServingClass() {
        var fixture = new ClassFileImporter().importClasses(ExactClassLocatorRootTestResource.class,
                InterfaceServedCompletionTestResource.class);

        assertThatThrownBy(() -> noResourceMapsRawClaimsCompletion().check(fixture))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining(InterfaceServedCompletionTestResource.class.getName() + ".complete(")
                .hasMessageContaining("/v1/onboarding-requests/{requestId}/eherkenning/complete");
    }

    @Test
    void rule_ignoresAClassLocatorWhoseBoundTheServingClassDoesNotImplement() {
        var fixture = new ClassFileImporter().importClasses(UnrelatedBoundClassLocatorRootTestResource.class,
                UnrelatedContract.class, LocatedCompletionTestResource.class);

        assertThatCode(() -> noResourceMapsRawClaimsCompletion().check(fixture)).doesNotThrowAnyException();
    }

    @Test
    void rule_ignoresAClassLocatorWhoseTypeArgumentIsUnrelatedToTheServingClass() {
        var fixture = new ClassFileImporter().importClasses(UnrelatedExactClassLocatorRootTestResource.class,
                UnrelatedContract.class, LocatedCompletionTestResource.class);

        assertThatCode(() -> noResourceMapsRawClaimsCompletion().check(fixture)).doesNotThrowAnyException();
    }

    static ArchRule noResourceMapsRawClaimsCompletion() {
        return methods().should(new ArchCondition<JavaMethod>("not map a path ending in " + FORBIDDEN_SUFFIX) {
            private final List<JavaMethod> locators = new ArrayList<>();

            @Override
            public void init(Collection<JavaMethod> allMethods) {
                locators.clear();
                allMethods.stream().filter(StepUpCompleteRouteArchitectureTest::isLocator).forEach(locators::add);
            }

            @Override
            public void check(JavaMethod method, ConditionEvents events) {
                if (!isResourceMethod(method)) {
                    return;
                }
                for (String path : routesOf(method, locators)) {
                    if (path.endsWith(FORBIDDEN_SUFFIX)) {
                        events.add(SimpleConditionEvent.violated(method,
                                String.format("%s maps %s", method.getFullName(), path)));
                    }
                }
            }
        }).allowEmptyShould(true);
    }

    private static boolean isResourceMethod(JavaMethod method) {
        return declarationsOf(method).stream()
                .flatMap(declaration -> declaration.getAnnotations().stream())
                .anyMatch(annotation -> annotation.getRawType().isAnnotatedWith(HttpMethod.class));
    }

    /// A sub-resource locator: a `@Path` method with no HTTP method that returns the sub-resource.
    private static boolean isLocator(JavaMethod method) {
        return !isResourceMethod(method) && !method.getRawReturnType().isEquivalentTo(void.class)
                && declarationsOf(method).stream().anyMatch(declaration -> declaration.isAnnotatedWith(Path.class));
    }

    /// Every full route of a resource method: its own route behind each locator chain that reaches its owner.
    private static List<String> routesOf(JavaMethod method, List<JavaMethod> locators) {
        String own = methodPathOf(method);
        return prefixesOf(method.getOwner(), locators, new HashSet<>()).stream()
                .map(prefix -> normalize(prefix + "/" + own))
                .toList();
    }

    /// The paths under which `type` is served: its own class path when it has one, and the path of every locator
    /// returning it (or a supertype of it) behind the prefixes of the locator's own owner.
    private static List<String> prefixesOf(JavaClass type, List<JavaMethod> locators, Set<JavaClass> visiting) {
        List<String> prefixes = new ArrayList<>();
        Optional<String> classPath = selfAndSupertypes(type)
                .flatMap(supertype -> supertype.tryGetAnnotationOfType(Path.class).stream())
                .findFirst().map(Path::value);
        classPath.ifPresent(prefixes::add);
        if (visiting.add(type)) {
            for (JavaMethod locator : locators) {
                if (locatorServes(locator, type)) {
                    String locatorPath = methodPathOf(locator);
                    for (String prefix : prefixesOf(locator.getOwner(), locators, visiting)) {
                        prefixes.add(prefix + "/" + locatorPath);
                    }
                }
            }
            visiting.remove(type);
        }
        if (prefixes.isEmpty()) {
            prefixes.add("");
        }
        return prefixes;
    }

    /// Whether `locator` can hand the request to an instance of `type`. A `Class<…>` locator is resolved through its
    /// type argument; a `Class<?>`, a lower-bounded `Class<? super X>` (no upper bound) or a raw `Class` could name any
    /// class, so it matches every type.
    private static boolean locatorServes(JavaMethod locator, JavaClass type) {
        JavaClass returned = locator.getRawReturnType();
        if (!returned.isEquivalentTo(Class.class)) {
            return type.isAssignableTo(returned.getName());
        }
        if (locator.getReturnType() instanceof JavaParameterizedType parameterized
                && parameterized.getActualTypeArguments().size() == 1) {
            JavaType argument = parameterized.getActualTypeArguments().get(0);
            if (argument instanceof JavaWildcardType wildcard) {
                return wildcard.getUpperBounds().isEmpty() || wildcard.getUpperBounds().stream()
                        .anyMatch(bound -> type.isAssignableTo(bound.toErasure().getName()));
            }
            return type.isAssignableTo(argument.toErasure().getName());
        }
        return true;
    }

    private static String methodPathOf(JavaMethod method) {
        return declarationsOf(method).stream()
                .flatMap(declaration -> declaration.tryGetAnnotationOfType(Path.class).stream())
                .findFirst().map(Path::value).orElse("");
    }

    private static String normalize(String route) {
        return ("/" + route).replaceAll("/+", "/").replaceAll("/$", "");
    }

    /// The method itself, then every supertype method it overrides.
    private static List<JavaMethod> declarationsOf(JavaMethod method) {
        String[] parameterTypeNames = method.getRawParameterTypes().stream()
                .map(JavaClass::getName)
                .toArray(String[]::new);
        return selfAndSupertypes(method.getOwner())
                .flatMap(type -> type.tryGetMethod(method.getName(), parameterTypeNames).stream())
                .toList();
    }

    private static Stream<JavaClass> selfAndSupertypes(JavaClass type) {
        return Stream.of(Stream.of(type), type.getAllRawSuperclasses().stream(), type.getAllRawInterfaces().stream())
                .flatMap(types -> types);
    }

    /// The negative fixture: a resource shaped exactly like the production route the rule forbids.
    ///
    /// @implNote `@IfBuildProfile` on a profile that never runs keeps Quarkus from serving it in `@QuarkusTest`, where
    ///           it would collide with the test-only resource at the same path; the rule ignores that annotation.
    @IfBuildProfile("never-built")
    @Path("/v1/onboarding-requests/{requestId}/eherkenning")
    static class RawClaimsCompletionTestResource {

        @POST
        @Path("/complete")
        @RolesAllowed(Roles.REQUESTOR)
        public void complete(@PathParam("requestId") UUID requestId) {
            // Never served; exists only to be imported by the rule's own test.
        }
    }

    /// Carries the HTTP method and sub-path that [InterfaceMappedCompletionTestResource] inherits.
    interface CompletionMethodMapping {

        @POST
        @Path("/complete")
        void complete(UUID requestId);
    }

    /// The negative fixture whose method mapping comes from an implemented interface.
    @IfBuildProfile("never-built")
    @Path("/v1/onboarding-requests/{requestId}/eherkenning")
    static class InterfaceMappedCompletionTestResource implements CompletionMethodMapping {

        @Override
        public void complete(UUID requestId) {
            // Never served; exists only to be imported by the rule's own test.
        }
    }

    /// Carries the class path that [SuperclassPathCompletionTestResource] inherits.
    @IfBuildProfile("never-built")
    @Path("/v1/onboarding-requests/{requestId}/eherkenning")
    abstract static class CompletionClassPath {
    }

    /// The negative fixture whose class path comes from its superclass.
    @IfBuildProfile("never-built")
    static class SuperclassPathCompletionTestResource extends CompletionClassPath {

        @POST
        @Path("/complete")
        public void complete(@PathParam("requestId") UUID requestId) {
            // Never served; exists only to be imported by the rule's own test.
        }
    }

    /// A root resource whose locator hands the request to a sub-resource without a class path of its own.
    @IfBuildProfile("never-built")
    @Path("/v1/onboarding-requests/{requestId}")
    static class LocatorRootTestResource {

        @Path("/eherkenning")
        public LocatedCompletionTestResource eherkenning() {
            return new LocatedCompletionTestResource();
        }
    }

    /// The negative fixture whose full route exists only through [LocatorRootTestResource].
    @IfBuildProfile("never-built")
    static class LocatedCompletionTestResource {

        @POST
        @Path("/complete")
        public void complete() {
            // Never served; exists only to be imported by the rule's own test.
        }
    }

    /// The root of a two-level locator chain.
    @IfBuildProfile("never-built")
    @Path("/v1/onboarding-requests")
    static class ChainRootTestResource {

        @Path("/{requestId}")
        public ChainMiddleTestResource request() {
            return new ChainMiddleTestResource();
        }
    }

    /// The middle of the chain: a sub-resource that is itself a locator.
    @IfBuildProfile("never-built")
    static class ChainMiddleTestResource {

        @Path("/eherkenning")
        public ChainLeafTestResource eherkenning() {
            return new ChainLeafTestResource();
        }
    }

    /// The negative fixture at the end of the chain.
    @IfBuildProfile("never-built")
    static class ChainLeafTestResource {

        @POST
        @Path("/complete")
        public void complete() {
            // Never served; exists only to be imported by the rule's own test.
        }
    }

    /// A locator returning its own type, so the locator graph has a cycle; the forbidden route exists only by going
    /// through the cycle once.
    @IfBuildProfile("never-built")
    @Path("/v1/cycle")
    static class CyclicLocatorTestResource {

        @Path("/eherkenning")
        public CyclicLocatorTestResource again() {
            return this;
        }

        @POST
        @Path("/complete")
        public void complete() {
            // Never served; exists only to be imported by the rule's own test.
        }
    }

    /// The supertype an interface-returning locator names, so the match has to follow the supertype.
    interface LocatedContract {
    }

    /// The negative fixture served through [LocatedContract].
    @IfBuildProfile("never-built")
    static class InterfaceServedCompletionTestResource implements LocatedContract {

        @POST
        @Path("/complete")
        public void complete() {
            // Never served; exists only to be imported by the rule's own test.
        }
    }

    /// A root whose locator returns an interface, not the concrete sub-resource.
    @IfBuildProfile("never-built")
    @Path("/v1/onboarding-requests/{requestId}")
    static class InterfaceLocatorRootTestResource {

        @Path("/eherkenning")
        public LocatedContract eherkenning() {
            return new InterfaceServedCompletionTestResource();
        }
    }

    /// A root whose locator returns a bounded `Class<? extends …>`.
    @IfBuildProfile("never-built")
    @Path("/v1/onboarding-requests/{requestId}")
    static class BoundedClassLocatorRootTestResource {

        @Path("/eherkenning")
        public Class<? extends LocatedContract> eherkenning() {
            return InterfaceServedCompletionTestResource.class;
        }
    }

    /// A root whose locator returns an unbounded `Class<?>`.
    @IfBuildProfile("never-built")
    @Path("/v1/onboarding-requests/{requestId}")
    static class WildcardClassLocatorRootTestResource {

        @Path("/eherkenning")
        public Class<?> eherkenning() {
            return LocatedCompletionTestResource.class;
        }
    }

    /// A root whose locator returns a raw `Class`.
    @IfBuildProfile("never-built")
    @Path("/v1/onboarding-requests/{requestId}")
    @SuppressWarnings("rawtypes")
    static class RawClassLocatorRootTestResource {

        @Path("/eherkenning")
        public Class eherkenning() {
            return LocatedCompletionTestResource.class;
        }
    }

    /// A contract the class serving `/complete` in the negative `Class<…>` fixtures does not implement.
    interface UnrelatedContract {
    }

    /// A root whose locator returns `Class<X>` naming the serving class itself.
    @IfBuildProfile("never-built")
    @Path("/v1/onboarding-requests/{requestId}")
    static class ExactClassLocatorRootTestResource {

        @Path("/eherkenning")
        public Class<InterfaceServedCompletionTestResource> eherkenning() {
            return InterfaceServedCompletionTestResource.class;
        }
    }

    /// A root whose `Class<? extends …>` bound excludes the class serving `/complete`.
    @IfBuildProfile("never-built")
    @Path("/v1/onboarding-requests/{requestId}")
    static class UnrelatedBoundClassLocatorRootTestResource {

        @Path("/eherkenning")
        public Class<? extends UnrelatedContract> eherkenning() {
            throw new UnsupportedOperationException();
        }
    }

    /// A root whose `Class<X>` argument is unrelated to the class serving `/complete`.
    @IfBuildProfile("never-built")
    @Path("/v1/onboarding-requests/{requestId}")
    static class UnrelatedExactClassLocatorRootTestResource {

        @Path("/eherkenning")
        public Class<UnrelatedContract> eherkenning() {
            throw new UnsupportedOperationException();
        }
    }
}
