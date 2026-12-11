package org.bdinetwork.asr;

import java.util.Set;

import org.bdinetwork.asr.testsupport.NotCoreTestFixtures;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaMethod;
import com.tngtech.archunit.core.domain.JavaParameter;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static org.bdinetwork.asr.RestArchRules.restEndpoints;

import io.smallrye.common.annotation.RunOnVirtualThread;

/// ArchUnit rules that pin the REST execution model: resources are imperative boundary adapters, made scalable with
/// virtual threads rather than reactive endpoint signatures.
@AnalyzeClasses(packages = { "org.bdinetwork", "nl.ctn" }, importOptions = { ImportOption.DoNotIncludeTests.class,
        NotCoreTestFixtures.class })
public class RestExecutionArchitectureTest {

    private static final Set<String> REACTIVE_TYPE_NAMES = Set.of(
            "io.smallrye.mutiny.Uni",
            "io.smallrye.mutiny.Multi",
            "java.util.concurrent.CompletionStage",
            "java.util.concurrent.CompletableFuture",
            "org.reactivestreams.Publisher",
            "org.reactivestreams.Subscriber",
            "org.reactivestreams.Processor",
            "java.util.concurrent.Flow",
            "java.util.concurrent.Flow.Publisher",
            "java.util.concurrent.Flow.Subscriber",
            "java.util.concurrent.Flow.Processor");

    @ArchTest
    static final ArchRule rest_endpoints_should_run_on_virtual_threads = restEndpoints()
            .should().beAnnotatedWith(RunOnVirtualThread.class)
            .orShould().beDeclaredInClassesThat().areAnnotatedWith(RunOnVirtualThread.class)
            .allowEmptyShould(true)
            .as("REST endpoints should run on virtual threads; resources are imperative boundary adapters");

    @ArchTest
    static final ArchRule rest_resources_should_not_depend_on_reactive_types = classes()
            .that().resideInAnyPackage("..rest..", "..resource..", "..api..").should(new ArchCondition<>(
                    "not depend on Mutiny, Reactive Streams, Flow, CompletionStage, or CompletableFuture") {
                @Override
                public void check(JavaClass item, ConditionEvents events) {
                    item.getDirectDependenciesFromSelf().stream()
                            .map(dependency -> dependency.getTargetClass().getName())
                            .filter(RestExecutionArchitectureTest::isReactiveType)
                            .distinct()
                            .forEach(typeName -> events.add(SimpleConditionEvent.violated(item,
                                    "REST resource " + item.getName() + " depends on reactive type " + typeName
                                            + "; use imperative code with @RunOnVirtualThread instead.")));
                }
            }).as("REST resources should not use reactive patterns");

    @ArchTest
    static final ArchRule rest_endpoint_signatures_should_not_expose_reactive_types = restEndpoints()
            .should(new ArchCondition<>("not expose reactive types") {
                @Override
                public void check(JavaMethod method, ConditionEvents events) {
                    rejectReactiveType(method, method.getRawReturnType(), "return type", events);

                    for (JavaParameter parameter : method.getParameters()) {
                        rejectReactiveType(method, parameter.getRawType(), "parameter type", events);
                    }
                }

                private void rejectReactiveType(
                        JavaMethod method,
                        JavaClass type,
                        String usage,
                        ConditionEvents events) {
                    if (isReactiveType(type.getName())) {
                        events.add(SimpleConditionEvent.violated(method,
                                "REST endpoint " + method.getFullName() + " has reactive " + usage + " "
                                        + type.getName()
                                        + "; resources should be imperative and use @RunOnVirtualThread."));
                    }
                }
            }).as("REST endpoint signatures should not expose reactive types");

    private static boolean isReactiveType(String typeName) {
        return REACTIVE_TYPE_NAMES.contains(typeName)
                || typeName.startsWith("io.smallrye.mutiny.")
                || typeName.startsWith("org.reactivestreams.");
    }
}
