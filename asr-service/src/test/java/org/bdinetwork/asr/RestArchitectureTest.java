package org.bdinetwork.asr;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import jakarta.annotation.security.DenyAll;
import jakarta.annotation.security.PermitAll;
import jakarta.annotation.security.RolesAllowed;
import jakarta.ws.rs.Path;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.domain.JavaField;
import com.tngtech.archunit.core.domain.JavaMethod;
import com.tngtech.archunit.core.domain.JavaModifier;
import com.tngtech.archunit.core.domain.JavaParameterizedType;
import com.tngtech.archunit.core.domain.JavaType;
import com.tngtech.archunit.core.domain.JavaWildcardType;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.asr.RestArchRules.restEndpoints;

/// ArchUnit rules that pin the REST-boundary conventions, so every endpoint declares its own authorization.
@AnalyzeClasses(packages = { "org.bdinetwork", "nl.ctn" })
public class RestArchitectureTest {

    private static final Set<String> TRIVIAL_TYPES = Set.of(String.class.getName(), UUID.class.getName(),
            Long.class.getName(), Integer.class.getName(), Boolean.class.getName(), "long", "int", "boolean", "void");

    /// Response record components typed `Object` somewhere in their generic type that predate the rule, by
    /// `Record.component`, each with the reason it stays untyped.
    private static final Map<String, String> UNTYPED_RESPONSE_COMPONENTS = Map.of(
            "org.bdinetwork.asr.attribute.dto.EvidenceResp.details",
            "the evidence provider's own details, shaped per provider behind the EvidenceDetailsSPI",
            "org.bdinetwork.asr.attribute.dto.EvidenceDetailsResp.details",
            "the evidence provider's own details, shaped per provider behind the EvidenceDetailsSPI",
            "org.bdinetwork.asr.participant.dto.ParticipantProfileResp$LinkedSystemsResp.endpoints",
            "always empty until an endpoint model exists");

    /// A response record publishes a typed shape: no component is `Object`, or holds `Object` or a wildcard anywhere in
    /// its generic type, such as `Map<String, Object>`. Such a component reaches the OpenAPI contract as a shapeless
    /// object, and the portals then hand-write its type.
    @ArchTest
    static final ArchRule response_records_publish_typed_components = classes().that().resideInAPackage("..dto..")
            .and().haveSimpleNameEndingWith("Resp").and().areAssignableTo(Record.class)
            .should(new ArchCondition<>("publish only typed components") {
                @Override
                public void check(JavaClass record, ConditionEvents events) {
                    for (JavaField component : record.getFields()) {
                        if (component.getModifiers().contains(JavaModifier.STATIC)) {
                            continue;
                        }
                        String name = record.getName() + "." + component.getName();
                        if (holdsObject(component.getType()) && !UNTYPED_RESPONSE_COMPONENTS.containsKey(name)) {
                            events.add(SimpleConditionEvent.violated(component, String.format(
                                    "%s is typed %s, which the OpenAPI contract publishes without a shape",
                                    name, component.getType().getName())));
                        }
                    }
                }
            }).because("a portal narrows a response by its generated type, never by a cast to a hand-written one");

    /// An allow-listed component still exists and is still untyped, so the list only ever shrinks.
    @ArchTest
    static void untyped_response_components_allow_list_is_live(JavaClasses classes) {
        UNTYPED_RESPONSE_COMPONENTS.keySet().forEach(name -> {
            var owner = name.substring(0, name.lastIndexOf('.'));
            var field = name.substring(name.lastIndexOf('.') + 1);
            assertThat(holdsObject(classes.get(owner).getField(field).getType()))
                    .as("%s is allow-listed as untyped but is typed now; drop it from the list", name).isTrue();
        });
    }

    private static boolean holdsObject(JavaType type) {
        if (type instanceof JavaWildcardType) {
            return true;
        }
        if (type instanceof JavaParameterizedType parameterized) {
            return parameterized.getActualTypeArguments().stream().anyMatch(RestArchitectureTest::holdsObject);
        }
        return type.toErasure().isEquivalentTo(Object.class);
    }

    @ArchTest
    static final ArchRule every_rest_endpoint_must_have_explicit_security_annotation = restEndpoints().should()
            .beAnnotatedWith(RolesAllowed.class).orShould().beAnnotatedWith(PermitAll.class).orShould()
            .beAnnotatedWith(DenyAll.class).because(
                    "every REST endpoint must explicitly declare its security posture to avoid accidental exposure (TDR-CORE-0031).");

    @ArchTest
    static void resource_methods_should_use_dto_or_trivial_types(JavaClasses classes) {
        ArchRule rule = restEndpoints().should(new ArchCondition<>("use DTOs or trivial types") {
            @Override
            public void check(JavaMethod method, ConditionEvents events) {
                // Check return type
                String returnTypeName = method.getRawReturnType().getName();
                if (!isAllowedType(returnTypeName)) {
                    events.add(SimpleConditionEvent.violated(method, String.format(
                            "Method %s has non-compliant return type %s", method.getFullName(), returnTypeName)));
                }

                // Check parameters
                for (com.tngtech.archunit.core.domain.JavaParameter parameter : method.getParameters()) {
                    String paramTypeName = parameter.getRawType().getName();
                    if (!isAllowedType(paramTypeName)) {
                        events.add(SimpleConditionEvent.violated(method, String.format(
                                "Method %s has non-compliant parameter type %s", method.getFullName(), paramTypeName)));
                    }
                }
            }

            private boolean isAllowedType(String typeName) {
                if (TRIVIAL_TYPES.contains(typeName))
                    return true;
                if (typeName.contains(".dto."))
                    return true;
                if (typeName.equals("jakarta.ws.rs.core.Response"))
                    return true;
                if (typeName.equals("org.jboss.resteasy.reactive.multipart.FileUpload"))
                    return true;
                if (typeName.startsWith("java.util.List") || typeName.startsWith("java.util.Set"))
                    return true;
                return false;
            }
        });
        rule.check(classes);
    }

    /// The Core resources whose tests moved to bdi-core-runtime, where `RestEndpointTestCoverageTest` applies this same
    /// convention to the same names; their tests are not on this module's test classpath.
    private static final Set<String> TESTED_IN_CORE = Set.of("AuditRecordResource", "BackgroundTaskResource",
            "OnboardingSettingsResource", "ParticipantInfoResource", "ParticipantResource",
            "SystemResource");

    private static boolean isTestedInCore(JavaClass resourceClass) {
        return TESTED_IN_CORE.contains(resourceClass.getSimpleName());
    }

    @ArchTest
    static void every_rest_endpoint_must_have_happy_and_unhappy_path_tests(JavaClasses classes) {
        ArchRule rule = restEndpoints().and().areNotAnnotatedWith(PermitAll.class)
                .should(new ArchCondition<>("have happy and unhappy path tests") {
                    @Override
                    public void check(JavaMethod method, ConditionEvents events) {
                        JavaClass resourceClass = method.getOwner();
                        if (isTestedInCore(resourceClass)) {
                            return;
                        }
                        String simpleResourceName = resourceClass.getSimpleName();
                        String testClassName = simpleResourceName + "Test";
                        JavaClass testClass = null;
                        for (JavaClass c : classes) {
                            if (c.getSimpleName().equals(testClassName)) {
                                testClass = c;
                                break;
                            }
                        }

                        if (testClass == null) {
                            events.add(SimpleConditionEvent.violated(method,
                                    String.format("Resource class %s has no corresponding test class ending in %s",
                                            resourceClass.getName(), testClassName)));
                            return;
                        }

                        String methodName = method.getName();
                        List<String> testMethodNames = testClass.getMethods().stream().map(JavaMethod::getName)
                                .filter(name -> name.startsWith(methodName + "_")).toList();

                        boolean hasHappy = testMethodNames.stream()
                                .anyMatch(name -> name.contains("allow") || name.contains("happy")
                                        || name.contains("success") || name.contains("200") || name.contains("201")
                                        || name.contains("202")
                                        || name.contains("204") || name.contains("ok"));
                        boolean hasUnhappy = testMethodNames.stream()
                                .anyMatch(name -> name.contains("deny") || name.contains("forbidden")
                                        || name.contains("unauthorized") || name.contains("401") || name.contains("403")
                                        || name.contains("fail"));

                        if (!hasHappy || !hasUnhappy) {
                            String missing = !hasHappy && !hasUnhappy ? "happy and unhappy path"
                                    : !hasHappy ? "happy path" : "unhappy path";
                            events.add(SimpleConditionEvent.violated(method,
                                    String.format("Method %s in %s is missing %s tests (convention: %s_...)",
                                            methodName, resourceClass.getSimpleName(), missing, methodName)));
                        }
                    }
                });
        rule.check(classes);
    }

    @ArchTest
    static void every_rest_resource_path_must_contain_version(JavaClasses classes) {
        ArchRule rule = restEndpoints()
                .should(new ArchCondition<>("contain a version number (v1, v2, etc.) in their path") {
                    @Override
                    public void check(JavaMethod method, ConditionEvents events) {
                        String classPath = "";
                        if (method.getOwner().isAnnotatedWith(Path.class)) {
                            classPath = method.getOwner().getAnnotationOfType(Path.class).value();
                        }

                        String methodPath = "";
                        if (method.isAnnotatedWith(Path.class)) {
                            methodPath = method.getAnnotationOfType(Path.class).value();
                        }

                        String fullPath = (classPath + "/" + methodPath).replace("//", "/");

                        // Regex: path segment starting with 'v' followed by digits
                        if (!fullPath.matches("(.*/|^)v[0-9]+(/.*|$)")) {
                            events.add(SimpleConditionEvent.violated(method,
                                    String.format("Method %s has non-versioned path: %s (TDR-CORE-0033)",
                                            method.getFullName(), fullPath)));
                        }
                    }
                });
        rule.check(classes);
    }
}
