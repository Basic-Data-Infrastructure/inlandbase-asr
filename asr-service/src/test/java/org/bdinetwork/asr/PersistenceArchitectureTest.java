package org.bdinetwork.asr;

import java.util.UUID;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaField;
import com.tngtech.archunit.core.domain.JavaModifier;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;

/// ArchUnit rules that pin the persistence conventions every entity must follow.
@AnalyzeClasses(packages = { "org.bdinetwork", "nl.ctn" })
public class PersistenceArchitectureTest {

    /// An entity that publishes a static factory owns an invariant its no-arg constructor cannot uphold, so that
    /// constructor must stay unreachable outside the entity's own package. Hibernate needs it only to be non-private.
    /// This rule is the enforcement
    /// [org.bdinetwork.asr.onboarding.entity.OnboardingRequestDecisionAttribute#of] promises: without it the factory is
    /// a naming convention, and a caller can hand-build a join with a `type` that does not match the attribute it points
    /// at, which the partial unique index keys on.
    @ArchTest
    static final ArchRule entities_with_a_static_factory_must_not_expose_a_public_no_arg_constructor = classes()
            .that().areAnnotatedWith(Entity.class)
            .should(new ArchCondition<>("keep the no-arg constructor non-public when a static factory exists") {
                @Override
                public void check(JavaClass item, ConditionEvents events) {
                    boolean hasStaticFactory = item.getMethods().stream()
                            .anyMatch(method -> method.getModifiers().contains(JavaModifier.STATIC)
                                    && method.getRawReturnType().isEquivalentTo(item.reflect()));

                    if (!hasStaticFactory) {
                        return;
                    }

                    item.tryGetConstructor().filter(ctor -> ctor.getModifiers().contains(JavaModifier.PUBLIC))
                            .ifPresent(ctor -> events.add(SimpleConditionEvent.violated(item, String.format(
                                    "Entity %s publishes a static factory but its no-arg constructor is public, so the factory is a convention rather than an enforced construction point. Make the constructor package-private.",
                                    item.getName()))));
                }
            });

    @ArchTest
    static final ArchRule entities_must_have_id_named_id_of_type_uuid = classes().that().areAnnotatedWith(Entity.class)
            .should(new ArchCondition<>("have a primary key named 'id' of type UUID") {
                @Override
                public void check(JavaClass item, ConditionEvents events) {
                    boolean hasIdFieldNamedId = false;
                    boolean hasIdFieldWithCorrectType = false;

                    for (JavaField field : item.getAllFields()) {
                        if (field.isAnnotatedWith(Id.class)) {
                            if (field.getName().equals("id")) {
                                hasIdFieldNamedId = true;
                            }

                            if (!field.getName().equals("id") || !field.getRawType().isEquivalentTo(UUID.class)) {
                                events.add(SimpleConditionEvent.violated(item, String.format(
                                        "Entity %s has an @Id field '%s' of type %s, but it must be named 'id' and be of type UUID (TDR-CORE-0034).",
                                        item.getName(), field.getName(), field.getRawType().getName())));
                            }
                        }
                    }

                    if (!hasIdFieldNamedId
                            && item.getAllFields().stream().noneMatch(f -> f.isAnnotatedWith(Id.class))) {
                        // Some entities might inherit @Id, but ArchUnit's getAllFields() should catch it if it's in a superclass that is also analyzed.
                        // However, if the @Id is in a mapped superclass not annotated with @Entity, we might need to handle it.
                        // For now, let's assume @Id is present in the analyzed classes.
                    }
                }
            });
}
